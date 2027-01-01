use super::*;

impl Record {
  pub fn words(&self) -> String {
    match self {
      Record::Put { kind: Kind::Copy, pairs, .. } => format!("copy {}", count(pairs.len())),
      Record::Put { kind: Kind::Move, pairs, .. } => format!("move {}", count(pairs.len())),
      Record::Bin(l) => format!("delete {}", count(l.len())),
      Record::Rename(..) => "rename".into(),
      Record::New(_) => "new folder".into(),
      Record::File(..) => "new file".into(),
      Record::Names(g) => format!("rename {}", count(names::count(g))),
      Record::Back(l, _) => format!("restore {}", count(l.len())),
      Record::Made(j, _) => if matches!(**j, Job::Pack(..)) { "compress" } else { "extract" }.into(),
    }
  }

  pub fn touches(&self) -> Vec<PathBuf> {
    match self {
      Record::Put { pairs, .. } => pairs.iter().flat_map(|(a, b)| [a.clone(), b.clone()]).collect(),
      Record::Bin(l) => l.iter().map(|p| p.0.clone()).collect(),
      Record::Rename(a, b) => vec![a.clone(), b.clone()],
      Record::New(a) | Record::File(a, _) | Record::Made(_, a) => vec![a.clone()],
      Record::Names(g) => g.iter().flatten().flat_map(|(a, b)| [a.clone(), b.clone()]).collect(),
      Record::Back(l, _) => l.iter().map(|p| p.0.clone()).collect(),
    }
  }

  pub fn folders(&self) -> Vec<PathBuf> {
    let up = |p: &PathBuf| p.parent().map(Path::to_path_buf);
    match self {
      Record::Put { pairs, .. } => pairs.iter().flat_map(|(a, b)| [up(a), up(b)]).flatten().collect(),
      Record::Bin(l) | Record::Back(l, _) => l.iter().filter_map(|p| up(&p.0)).collect(),
      Record::Names(g) => {
        let mut l: Vec<PathBuf> = g.iter().filter_map(|g| up(&g[0].0)).collect();
        l.dedup();
        l
      }
      Record::Rename(a, _) | Record::New(a) | Record::File(a, _) | Record::Made(_, a) => up(a).into_iter().collect(),
    }
  }
}

pub(super) fn undo(r: &Record, hooks: &Hooks) -> Report {
  let mut out = Report::default();
  let mut misses: Vec<Miss> = vec![];
  let mut miss = |path: &Path, why| misses.push(Miss { path: path.into(), why });
  let whole = |done: bool| if done { (Some(r.clone()), None) } else { (None, Some(r.clone())) };
  match r {
    Record::Put { kind, pairs, swapped, emptied } => {
      let (mut done, mut left) = ((vec![], vec![]), (vec![], vec![]));
      if *kind == Kind::Copy {
        let (here, gone): (Vec<Pair>, Vec<Pair>) = pairs.iter().cloned().partition(|p| there(&p.1).is_some());
        done.0 = gone;
        let list: Vec<PathBuf> = here.iter().map(|p| p.1.clone()).collect();
        if !here.is_empty() {
          for (p, binned) in here.into_iter().zip(to_bin(&list, hooks)) {
            match binned {
              Ok(_) => done.0.push(p),
              Err(why) => {
                miss(&p.1, why);
                left.0.push(p);
              }
            }
          }
        }
      } else {
        emptied.iter().rev().for_each(|d| _ = std::fs::create_dir_all(paths::whole(d)));
        let (mut steps, mut on) = (vec![], vec![]);
        for p @ (from, to) in pairs {
          let (Some(dir), Some(name)) = (from.parent(), from.file_name()) else { continue };
          if there(from).is_some() {
            miss(to, Why::Taken);
            left.0.push(p.clone());
          } else {
            let _ = std::fs::create_dir_all(paths::whole(dir));
            steps.push(Step::Move(to.clone(), dir.into(), name.to_string_lossy().into_owned()));
            on.push(p.clone());
          }
        }
        if !steps.is_empty() {
          let ran = engine::run(&steps, hooks);
          for (n, (p, moved)) in on.into_iter().zip(ran.done).enumerate() {
            let why = moved.err().or_else(|| ran.inner.iter().find(|i| i.0 == n).map(|i| i.2)).map(Why::from);
            match why {
              None => done.0.push(p),
              Some(why) => {
                miss(&p.1, why);
                if there(&p.1).is_some() {
                  left.0.push(p);
                }
              }
            }
          }
        }
        out.made = done.0.iter().map(|p: &Pair| p.0.clone()).collect();
      }
      for s @ (path, bin) in swapped {
        match from_bin(path, bin) {
          Ok(()) => done.1.push(s.clone()),
          Err(why) => {
            miss(path, why);
            if there(bin).is_some() {
              left.1.push(s.clone());
            }
          }
        }
      }
      let record = |(pairs, swapped): (Vec<Pair>, Vec<Pair>)| (!pairs.is_empty() || !swapped.is_empty()).then(|| Record::Put { kind: *kind, pairs, swapped, emptied: emptied.clone() });
      (out.record, out.left) = (record(done), record(left));
    }
    Record::Bin(l) => {
      let (mut done, mut left) = (vec![], vec![]);
      for p @ (path, bin) in l {
        match from_bin(path, bin) {
          Ok(()) => {
            out.made.push(path.clone());
            done.push(p.clone());
          }
          Err(why) => {
            miss(path, why);
            if there(bin).is_some() {
              left.push(p.clone());
            }
          }
        }
      }
      let record = |l: Vec<Pair>| (!l.is_empty()).then_some(Record::Bin(l));
      (out.record, out.left) = (record(done), record(left));
    }
    Record::Rename(a, b) => {
      let done = rename(b, &a.file_name().unwrap_or_default().to_string_lossy(), hooks);
      (misses, out.made) = (done.misses, done.made);
      if misses.is_empty() || there(b).is_some() {
        (out.record, out.left) = whole(misses.is_empty());
      }
    }
    Record::New(p) | Record::Made(_, p) if there(p).is_some() => {
      misses = delete(std::slice::from_ref(p), hooks).misses;
      (out.record, out.left) = whole(misses.is_empty());
    }
    Record::New(_) | Record::Made(..) => {}
    Record::File(p, _) => {
      let r = if there(p).is_some() { delete(std::slice::from_ref(p), hooks) } else { Report::default() };
      let kept = if let Some(Record::Bin(l)) = r.record { l.into_iter().next().map(|x| x.1) } else { None };
      if r.misses.is_empty() {
        out.record = Some(Record::File(p.clone(), kept));
      } else {
        out.left = whole(false).1;
      }
      misses = r.misses;
    }
    Record::Names(g) => return names::play(&names::turned(g), hooks),
    Record::Back(l, swapped) => {
      let list: Vec<PathBuf> = l.iter().map(|p| p.0.clone()).collect();
      misses = delete(&list, hooks).misses;
      let kept: Vec<Pair> = l.iter().filter(|p| misses.iter().any(|m| m.path == p.0)).filter(|p| there(&p.0).is_some()).cloned().collect();
      let mut held = vec![];
      for s @ (path, bin) in swapped {
        if let Err(why) = from_bin(path, bin) {
          misses.push(Miss { path: path.clone(), why });
          if there(bin).is_some() {
            held.push(s.clone());
          }
        }
      }
      out.left = (!kept.is_empty() || !held.is_empty()).then_some(Record::Back(kept, held));
    }
  }
  Report { misses, ..out }
}

pub(super) fn redo(r: &Record, ask: Ask, hooks: &Hooks) -> Report {
  match r {
    Record::Put { kind, pairs, .. } => {
      let list: Vec<_> = pairs.iter().filter_map(|(a, b)| Some((a.clone(), b.parent()?.to_path_buf(), b.file_name()?.to_string_lossy().into_owned()))).collect();
      put(*kind, &list, ask, hooks)
    }
    Record::Bin(l) => delete(&l.iter().map(|p| p.0.clone()).collect::<Vec<_>>(), hooks),
    Record::Rename(a, b) => rename(a, &b.file_name().unwrap_or_default().to_string_lossy(), hooks),
    Record::Made(j, _) => run(j, ask, hooks),
    Record::New(p) => new_folder(p.parent().unwrap_or(p), &paths::name(p), hooks),
    Record::Names(g) => names::play(g, hooks),
    Record::Back(..) => Report::default(),
    Record::File(p, kept) => match kept.as_ref().map_or(Err(Why::Gone), |b| from_bin(p, b)) {
      Ok(()) => Report { record: Some(Record::File(p.clone(), None)), made: vec![p.clone()], ..Default::default() },
      Err(why) => Report { misses: vec![Miss { path: p.clone(), why }], ..Default::default() },
    },
  }
}

pub fn left(job: &Job, at: &[PathBuf]) -> Option<Job> {
  let of = |l: &[PathBuf]| l.iter().filter(|p| at.iter().any(|d| paths::holds(p, d))).cloned().collect::<Vec<_>>();
  match job {
    Job::Put(k, l, to) => Some(Job::Put(*k, of(l), to.clone())),
    Job::Bin(l) => Some(Job::Bin(of(l))),
    Job::Erase(l) => Some(Job::Erase(of(l))),
    Job::Rename(..) | Job::NewFolder(..) | Job::NewFile(..) => Some(job.clone()),
    Job::Names(_) | Job::Restore(_) | Job::Clear(_) | Job::Pack(..) | Job::Unpack(..) | Job::Lend(..) | Job::Undo(_) | Job::Redo(_) => None,
  }
}

#[derive(Default)]
pub struct History {
  pub undo: Vec<Record>,
  pub redo: Vec<Record>,
}

const REMEMBERED: usize = 100;

impl History {
  pub fn done(&mut self, job: &Job, report: &Report) {
    match job {
      Job::Undo(Record::Back(..)) => self.undo.extend(report.left.clone()),
      Job::Undo(Record::Names(all)) => {
        let undone = if let Some(Record::Names(g)) = &report.record { names::turned(g) } else { vec![] };
        let done: std::collections::HashSet<&PathBuf> = undone.iter().map(|g| &g[0].0).collect();
        let left: names::Groups = all.iter().filter(|g| !done.contains(&g[0].0)).cloned().collect();
        self.undo.extend((!left.is_empty()).then_some(Record::Names(left)));
        self.redo.extend((!undone.is_empty()).then_some(Record::Names(undone)));
      }
      Job::Undo(r) => {
        self.undo.extend(report.left.clone());
        self.redo.extend(report.record.clone().or_else(|| report.misses.is_empty().then(|| r.clone())));
      }
      Job::Redo(_) => self.undo.extend(report.record.clone()),
      _ => {
        if let Some(r) = &report.record {
          self.undo.push(r.clone());
          self.redo.clear();
        }
      }
    }
    let extra = self.undo.len().saturating_sub(REMEMBERED);
    self.undo.drain(..extra);
  }
}
