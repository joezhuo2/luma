#![allow(non_upper_case_globals)]

use crate::act::Act;
use crate::geom::Rect;
use crate::ui::{Memory, Role};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use windows::core::{implement, IUnknown, Interface, Result, BOOL, BSTR, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::System::Com::SAFEARRAY;
use windows::Win32::System::Ole::{SafeArrayCreateVector, SafeArrayPutElement};
use windows::Win32::System::Variant::{VARIANT, VT_I4};
use windows::Win32::UI::Accessibility::*;

#[derive(Clone, Debug, PartialEq)]
struct Node {
  key: String,
  at: Rect,
  role: Role,
  name: String,
  does: bool,
}

#[derive(Default)]
struct Page {
  place: RECT,
  scale: f32,
  nodes: Vec<Node>,
  focus: Option<String>,
}

pub enum Asked {
  Names,
  Press(isize, String),
}

thread_local! {
  static TELL: Cell<fn(Asked)> = const { Cell::new(|_| ()) };
  static PAGES: RefCell<HashMap<isize, Page>> = RefCell::new(HashMap::new());
  static ASKED: Cell<bool> = const { Cell::new(false) };
}

pub fn tell(who: fn(Asked)) {
  TELL.set(who);
}

pub fn keep<'a>(panes: impl Iterator<Item = (HWND, RECT, f32, &'a Memory)>) {
  if !ASKED.get() {
    return;
  }
  PAGES.with_borrow_mut(|p| {
    p.clear();
    for (w, place, scale, m) in panes {
      let nodes = m.hits.iter().filter(|h| h.on && !h.name.is_empty()).map(|h| Node { key: h.key.clone(), at: h.at, role: h.role, name: h.name.replace('\n', ", ").replace('\t', " "), does: h.act != Act::None }).collect();
      p.insert(w.0 as isize, Page { place, scale, nodes, focus: m.focus.clone() });
    }
  });
}

fn node(w: isize, key: &str) -> Option<Node> {
  PAGES.with_borrow(|p| p.get(&w)?.nodes.iter().find(|n| n.key == key).cloned())
}

fn beside(w: isize, key: &str, by: i32) -> Option<String> {
  PAGES.with_borrow(|p| {
    let list = &p.get(&w)?.nodes;
    let i = list.iter().position(|n| n.key == key)? as i32 + by;
    usize::try_from(i).ok().and_then(|i| list.get(i)).map(|n| n.key.clone())
  })
}

fn end(w: isize, last: bool) -> Option<String> {
  PAGES.with_borrow(|p| {
    let list = &p.get(&w)?.nodes;
    if last { list.last() } else { list.first() }.map(|n| n.key.clone())
  })
}

fn number(key: &str) -> i32 {
  key.bytes().fold(0x811c_9dc5u32, |h, b| (h ^ b as u32).wrapping_mul(0x0100_0193)) as i32 & 0x7fff_ffff
}

#[implement(IRawElementProviderSimple, IRawElementProviderFragment, IRawElementProviderFragmentRoot)]
struct Root(isize);

#[implement(IRawElementProviderSimple, IRawElementProviderFragment, IInvokeProvider, IToggleProvider, IValueProvider, ISelectionItemProvider)]
struct Item(isize, String);

fn root(w: isize) -> Root {
  Root(w)
}

fn fragment(w: isize, key: Option<String>) -> Result<IRawElementProviderFragment> {
  key.map(|k| Item(w, k).into()).ok_or_else(windows::core::Error::empty)
}

impl IRawElementProviderSimple_Impl for Root_Impl {
  fn ProviderOptions(&self) -> Result<ProviderOptions> {
    Ok(ProviderOptions_ServerSideProvider | ProviderOptions_UseComThreading)
  }

  fn GetPatternProvider(&self, _: UIA_PATTERN_ID) -> Result<IUnknown> {
    Err(windows::core::Error::empty())
  }

  fn GetPropertyValue(&self, id: UIA_PROPERTY_ID) -> Result<VARIANT> {
    Ok(match id {
      UIA_ControlTypePropertyId => VARIANT::from(UIA_PaneControlTypeId.0),
      UIA_NamePropertyId => VARIANT::from(BSTR::from(crate::sys::windows::title(HWND(self.0 as _)))),
      UIA_IsKeyboardFocusablePropertyId => VARIANT::from(true),
      _ => VARIANT::default(),
    })
  }

  fn HostRawElementProvider(&self) -> Result<IRawElementProviderSimple> {
    unsafe { UiaHostProviderFromHwnd(HWND(self.0 as _)) }
  }
}

impl IRawElementProviderFragment_Impl for Root_Impl {
  fn Navigate(&self, to: NavigateDirection) -> Result<IRawElementProviderFragment> {
    match to {
      NavigateDirection_FirstChild => fragment(self.0, end(self.0, false)),
      NavigateDirection_LastChild => fragment(self.0, end(self.0, true)),
      _ => Err(windows::core::Error::empty()),
    }
  }

  fn GetRuntimeId(&self) -> Result<*mut SAFEARRAY> {
    Ok(std::ptr::null_mut())
  }

  fn BoundingRectangle(&self) -> Result<UiaRect> {
    Ok(PAGES.with_borrow(|p| p.get(&self.0).map(|p| UiaRect { left: p.place.left as f64, top: p.place.top as f64, width: (p.place.right - p.place.left) as f64, height: (p.place.bottom - p.place.top) as f64 }).unwrap_or_default()))
  }

  fn GetEmbeddedFragmentRoots(&self) -> Result<*mut SAFEARRAY> {
    Ok(std::ptr::null_mut())
  }

  fn SetFocus(&self) -> Result<()> {
    Ok(())
  }

  fn FragmentRoot(&self) -> Result<IRawElementProviderFragmentRoot> {
    Ok(root(self.0).into())
  }
}

impl IRawElementProviderFragmentRoot_Impl for Root_Impl {
  fn ElementProviderFromPoint(&self, x: f64, y: f64) -> Result<IRawElementProviderFragment> {
    let found = PAGES.with_borrow(|p| {
      let p = p.get(&self.0)?;
      let at = (((x - p.place.left as f64) / p.scale as f64) as f32, ((y - p.place.top as f64) / p.scale as f64) as f32);
      p.nodes.iter().rev().find(|n| n.at.has(at)).map(|n| n.key.clone())
    });
    fragment(self.0, found)
  }

  fn GetFocus(&self) -> Result<IRawElementProviderFragment> {
    let f = PAGES.with_borrow(|p| p.get(&self.0).and_then(|p| p.focus.clone())).filter(|k| node(self.0, k).is_some());
    fragment(self.0, f)
  }
}

impl Item_Impl {
  fn node(&self) -> Result<Node> {
    node(self.0, &self.1).ok_or_else(|| windows::core::Error::from_hresult(windows::core::HRESULT(UIA_E_ELEMENTNOTAVAILABLE as i32)))
  }

  fn press(&self) -> Result<()> {
    self.node()?;
    TELL.get()(Asked::Press(self.0, self.1.clone()));
    let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::PostMessageW(Some(HWND(self.0 as _)), windows::Win32::UI::WindowsAndMessaging::WM_NULL, WPARAM(0), LPARAM(0)) };
    Ok(())
  }
}

impl IRawElementProviderSimple_Impl for Item_Impl {
  fn ProviderOptions(&self) -> Result<ProviderOptions> {
    Ok(ProviderOptions_ServerSideProvider | ProviderOptions_UseComThreading)
  }

  fn GetPatternProvider(&self, id: UIA_PATTERN_ID) -> Result<IUnknown> {
    let n = self.node()?;
    let me = || -> IRawElementProviderSimple { Item(self.0, self.1.clone()).into() };
    match (id, n.role) {
      (UIA_InvokePatternId, Role::Button | Role::Item(_)) if n.does => me().cast(),
      (UIA_TogglePatternId, Role::Toggle(_)) => me().cast(),
      (UIA_ValuePatternId, Role::Slider(_) | Role::Field) => me().cast(),
      (UIA_SelectionItemPatternId, Role::Tab(_) | Role::Item(_)) => me().cast(),
      _ => Err(windows::core::Error::empty()),
    }
  }

  fn GetPropertyValue(&self, id: UIA_PROPERTY_ID) -> Result<VARIANT> {
    let n = self.node()?;
    Ok(match id {
      UIA_ControlTypePropertyId => VARIANT::from(match n.role {
        Role::Button => UIA_ButtonControlTypeId.0,
        Role::Toggle(_) => UIA_CheckBoxControlTypeId.0,
        Role::Tab(_) => UIA_TabItemControlTypeId.0,
        Role::Slider(_) => UIA_SliderControlTypeId.0,
        Role::Field => UIA_EditControlTypeId.0,
        Role::Item(_) => UIA_ListItemControlTypeId.0,
        Role::Still => UIA_TextControlTypeId.0,
      }),
      UIA_NamePropertyId => VARIANT::from(BSTR::from(n.name)),
      UIA_AutomationIdPropertyId => VARIANT::from(BSTR::from(n.key)),
      UIA_IsKeyboardFocusablePropertyId => VARIANT::from(n.role != Role::Still),
      UIA_HasKeyboardFocusPropertyId => VARIANT::from(PAGES.with_borrow(|p| p.get(&self.0).is_some_and(|p| p.focus.as_ref() == Some(&self.1)))),
      UIA_IsControlElementPropertyId | UIA_IsContentElementPropertyId | UIA_IsEnabledPropertyId => VARIANT::from(true),
      _ => VARIANT::default(),
    })
  }

  fn HostRawElementProvider(&self) -> Result<IRawElementProviderSimple> {
    Err(windows::core::Error::empty())
  }
}

impl IRawElementProviderFragment_Impl for Item_Impl {
  fn Navigate(&self, to: NavigateDirection) -> Result<IRawElementProviderFragment> {
    match to {
      NavigateDirection_Parent => Ok(root(self.0).into()),
      NavigateDirection_NextSibling => fragment(self.0, beside(self.0, &self.1, 1)),
      NavigateDirection_PreviousSibling => fragment(self.0, beside(self.0, &self.1, -1)),
      _ => Err(windows::core::Error::empty()),
    }
  }

  fn GetRuntimeId(&self) -> Result<*mut SAFEARRAY> {
    unsafe {
      let a = SafeArrayCreateVector(VT_I4, 0, 2);
      for (i, v) in [UiaAppendRuntimeId as i32, number(&self.1)].iter().enumerate() {
        SafeArrayPutElement(a, &(i as i32), v as *const i32 as _)?;
      }
      Ok(a)
    }
  }

  fn BoundingRectangle(&self) -> Result<UiaRect> {
    let n = self.node()?;
    Ok(PAGES.with_borrow(|p| {
      p.get(&self.0)
        .map(|p| {
          let r = n.at.times(p.scale);
          UiaRect { left: p.place.left as f64 + r.x as f64, top: p.place.top as f64 + r.y as f64, width: r.w as f64, height: r.h as f64 }
        })
        .unwrap_or_default()
    }))
  }

  fn GetEmbeddedFragmentRoots(&self) -> Result<*mut SAFEARRAY> {
    Ok(std::ptr::null_mut())
  }

  fn SetFocus(&self) -> Result<()> {
    Ok(())
  }

  fn FragmentRoot(&self) -> Result<IRawElementProviderFragmentRoot> {
    Ok(root(self.0).into())
  }
}

impl IInvokeProvider_Impl for Item_Impl {
  fn Invoke(&self) -> Result<()> {
    self.press()
  }
}

impl IToggleProvider_Impl for Item_Impl {
  fn Toggle(&self) -> Result<()> {
    self.press()
  }

  fn ToggleState(&self) -> Result<ToggleState> {
    Ok(if self.node()?.role == Role::Toggle(true) { ToggleState_On } else { ToggleState_Off })
  }
}

impl IValueProvider_Impl for Item_Impl {
  fn SetValue(&self, _: &PCWSTR) -> Result<()> {
    Err(windows::Win32::Foundation::E_NOTIMPL.into())
  }

  fn Value(&self) -> Result<BSTR> {
    Ok(match self.node()?.role {
      Role::Slider(v) => BSTR::from(format!("{v}%")),
      _ => BSTR::new(),
    })
  }

  fn IsReadOnly(&self) -> Result<BOOL> {
    Ok(true.into())
  }
}

impl ISelectionItemProvider_Impl for Item_Impl {
  fn Select(&self) -> Result<()> {
    self.press()
  }

  fn AddToSelection(&self) -> Result<()> {
    self.press()
  }

  fn RemoveFromSelection(&self) -> Result<()> {
    Ok(())
  }

  fn IsSelected(&self) -> Result<BOOL> {
    Ok(matches!(self.node()?.role, Role::Tab(true) | Role::Item(true)).into())
  }

  fn SelectionContainer(&self) -> Result<IRawElementProviderSimple> {
    Ok(root(self.0).into())
  }
}

pub fn answer(w: HWND, a: WPARAM, l: LPARAM) -> Option<LRESULT> {
  if l.0 as i32 != UiaRootObjectId {
    return None;
  }
  if !ASKED.replace(true) {
    TELL.get()(Asked::Names);
  }
  let r: IRawElementProviderSimple = root(w.0 as isize).into();
  Some(unsafe { UiaReturnRawElementProvider(w, a, l, &r) })
}

pub fn focus_moved(w: HWND) {
  if !ASKED.get() || !unsafe { UiaClientsAreListening() }.as_bool() {
    return;
  }
  let id = w.0 as isize;
  if let Some(k) = PAGES.with_borrow(|p| p.get(&id).and_then(|p| p.focus.clone())) {
    let i: IRawElementProviderSimple = Item(id, k).into();
    let _ = unsafe { UiaRaiseAutomationEvent(&i, UIA_AutomationFocusChangedEventId) };
  }
}
