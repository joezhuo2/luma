use tauri::{Manager, RunEvent, WindowEvent};

mod autostart;
mod chrome;
mod claude_talk;
mod command_box;
mod convert;
mod converter;
mod github;
mod diagnostics;
mod files;
#[cfg(windows)]
mod folders;
mod harness;
mod hotkey;
mod installer;
mod legacy;
mod portal;
mod reels;
mod settings;
mod setup;
mod sidecar;
mod taskbar;
mod terminal;
mod tray;
mod updater;
mod vault;
mod window;

/// Stops the processes the app spawned: the taskbar, shells, agents and the sidecar. Runs
/// on exit, and before an update's installer starts (src-tauri/src/updater.rs)
/// so none of them holds a file the installer replaces.
pub(crate) fn stop_children(app: &tauri::AppHandle) {
  taskbar::stop(app);
  terminal::shutdown(app);
  harness::shutdown(app);
  sidecar::stop(app);
  converter::shutdown();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  if let Err(err) = legacy::migrate(&taskbar::claude::config_dir()) {
    legacy::tell_locked(&err);
    return;
  }
  let app = tauri::Builder::default()
    // Must be registered first. Opening the app while it already runs (for
    // example hidden in the tray after login) shows the existing window
    // instead of starting a second process that cannot claim the hotkey.
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      #[cfg(windows)]
      {
        let paths = converter::entry::paths_from_args(&args);
        if !paths.is_empty() {
          let apply = converter::entry::serial();
          if converter::is_active() {
            drop(apply);
            converter::deliver_files(paths);
            return;
          }
          converter::entry::hold(paths);
        }
      }
      #[cfg(not(windows))]
      let _ = args;
      window::show(app);
    }))
    .plugin(
      tauri_plugin_log::Builder::default()
        .level(log::LevelFilter::Info)
        .build(),
    )
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_shell::init())
    .plugin(tauri_plugin_dialog::init())
    // Desktop toasts for task due times, calendar reminders, Pomodoro phase
    // changes and Portal unread counts, scheduled by the webview
    // (src/lib/app/notifications.ts).
    .plugin(tauri_plugin_notification::init())
    .plugin(hotkey::plugin())
    .plugin(autostart::plugin())
    .plugin(tauri_plugin_updater::Builder::new().build())
    // Closing the window hides it to the tray so the hotkey stays live. Tray
    // Quit calls app.exit, which does not go through CloseRequested.
    .on_window_event(|window, event| {
      if window.label() == "main" && matches!(event, WindowEvent::Resized(_)) {
        window::resized(window);
      }
      if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        // Same path as the tray and hotkey, so caches are trimmed and the page
        // hears it went hidden.
        if window.label() == "main" {
          window::hide(window.app_handle());
        } else {
          let _ = window.hide();
        }
      }
    })
    .manage(sidecar::SidecarState::default())
    .manage(hotkey::HotkeyState::default())
    .manage(vault::VaultState::default())
    .manage(terminal::TerminalState::default())
    .manage(portal::PortalState::default())
    .manage(harness::HarnessState::default())
    .manage(installer::InstallerState::default())
    .manage(updater::UpdaterState::default())
    .manage(diagnostics::DiagnosticsState::default())
    .invoke_handler(tauri::generate_handler![
      hotkey::get_global_shortcut,
      hotkey::set_global_shortcut,
      hotkey::pause_global_shortcut,
      autostart::get_launch_at_login,
      autostart::set_launch_at_login,
      diagnostics::diagnostics_append,
      diagnostics::diagnostics_read,
      tray::update_tray_pomodoro,
      vault::get_vault_status,
      vault::pick_vault,
      vault::list_vault,
      vault::read_vault_file,
      vault::write_vault_file,
      vault::read_vault_binary,
      vault::write_vault_binary,
      vault::import_vault_file,
      vault::move_vault_path,
      vault::trash_vault_path,
      vault::restore_vault_path,
      vault::reveal_vault_path,
      vault::watch_vault,
      convert::convert_to_pdf,
      github::github_inbox,
      github::github_activity,
      github::github_repos,
      github::github_stars,
      terminal::terminal_list,
      terminal::terminal_open,
      terminal::terminal_attach,
      terminal::terminal_restart,
      terminal::terminal_close,
      terminal::terminal_write,
      terminal::terminal_resize,
      terminal::terminal_window,
      portal::portal_show,
      portal::portal_hide,
      portal::portal_snapshot,
      portal::portal_fade_out,
      portal::portal_nav,
      portal::portal_open_external,
      portal::portal_sign_out,
      portal::portal_remove,
      portal::portal_rebuild,
      portal::portal_unload,
      portal::shortcuts::portal_set_shortcuts,
      portal::portal_prune,
      portal::reader::posts_read,
      portal::reader::reels_read,
      portal::reader::reel_watch,
      portal::reader::cart_read,
      reels::reels_scan,
      reels::reels_file,
      reels::reels_show,
      chrome::open_chrome,
      claude_talk::claude_projects,
      claude_talk::claude_talk,
      harness::harness_env_status,
      harness::harness_install_runtime,
      harness::harness_get_config,
      harness::harness_set_config,
      harness::harness_set_key,
      harness::harness_discover,
      harness::harness_probe,
      harness::harness_dsh_start,
      harness::harness_acp_open_session,
      harness::harness_claude_start,
      harness::harness_send,
      harness::harness_kill,
      harness::harness_reset,
      harness::harness_pick_folder,
      harness::harness_create_project,
      harness::harness_state_load,
      harness::harness_state_save,
      harness::harness_chat_load,
      harness::harness_chat_save,
      harness::harness_chat_delete,
      harness::git::harness_checkpoint,
      harness::git::harness_restore_checkpoint,
      harness::git::harness_git_status,
      harness::git::harness_git_diff,
      harness::git::harness_git_revert,
      harness::git::harness_git_commit,
      installer::installer_status,
      installer::installer_releases,
      installer::installer_download,
      installer::installer_pick_source,
      installer::installer_build,
      installer::installer_cancel_build,
      installer::installer_reveal,
      updater::update_check,
      updater::update_download,
      updater::update_install,
      updater::update_reinstall,
      sidecar::sidecar_ensure,
      window::window_trim,
      setup::setup_env_status,
      setup::setup_write_env,
      files::files_info,
      files::files_set,
      files::files_open,
      taskbar::taskbar_info,
      taskbar::taskbar_set,
      taskbar::program_styles,
      taskbar::program_style_set,
      taskbar::taskbar_share,
      taskbar::taskbar_times,
      taskbar::taskbar_reply,
      taskbar::claude::taskbar_claude_hooks_installed,
      taskbar::claude::taskbar_claude_hooks,
      taskbar::quotes::stock_quote,
      taskbar::quotes::stocks_get,
      taskbar::quotes::stocks_set,
      converter::commands::converter_config,
      converter::commands::converter_set_config,
      converter::commands::converter_presets_export,
      converter::commands::converter_presets_import,
      converter::commands::converter_restore_presets,
      converter::commands::converter_tools,
      converter::commands::converter_install_tool,
    ])
    .setup(|_app| {
      let in_tray = std::env::args().any(|arg| arg == autostart::HIDDEN_ARG);
      window::create(_app.handle(), in_tray)?;
      hotkey::init(_app.handle());
      vault::init(_app.handle());
      autostart::init(_app.handle());
      portal::allow_own_requests(_app.handle(), "main");
      converter::init(_app.handle());
      #[cfg(windows)]
      converter::entry::hold(converter::entry::paths_from_args(&std::env::args().collect::<Vec<_>>()));
      taskbar::init(_app.handle());
      files::init(_app.handle());
      terminal::keep_ready();

      if in_tray {
        window::hide(_app.handle());
      } else {
        window::show(_app.handle());
      }

      // Not fatal: the window and hotkey still work without a tray.
      if let Err(err) = tray::init(_app.handle()) {
        log::error!("[tray] failed to create: {err}");
      }

      // The luna-api sidecar is not started here: the webview starts it on
      // its first /api/* request (sidecar.rs).
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application");

  app.run(|app, event| {
    if let RunEvent::Exit = event {
      stop_children(app);
    }
  });
}
