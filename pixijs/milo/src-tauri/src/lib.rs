use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager};
use tauri_plugin_positioner::{Position, WindowExt};

fn move_to_next_monitor(window: &tauri::WebviewWindow) {
    let monitors: Vec<_> = window.available_monitors().unwrap_or_default();
    if monitors.len() <= 1 {
        return;
    }

    let current = match window.current_monitor() {
        Ok(Some(m)) => m,
        _ => return,
    };

    let current_pos = current.position();
    let current_size = current.size();
    let current_idx = monitors.iter().position(|m| {
        m.position() == current_pos && m.size() == current_size
    });

    let next_idx = match current_idx {
        Some(i) => (i + 1) % monitors.len(),
        None => 0,
    };

    let next = &monitors[next_idx];
    let next_pos = next.position();
    let next_size = next.size();
    let win_size = window.outer_size().unwrap_or_default();

    let x = next_pos.x + next_size.width as i32 - win_size.width as i32;
    let y = next_pos.y + next_size.height as i32 - win_size.height as i32;

    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_positioner::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let window = app.get_webview_window("main").unwrap();
            let _ = window.move_window(Position::BottomRight);
            window.show().unwrap();
            window.set_ignore_cursor_events(true).unwrap();

            // Build tray menu
            let move_item = MenuItemBuilder::with_id("move_screen", "Move to other screen")
                .build(app)?;
            let mute_item = MenuItemBuilder::with_id("mute", "Mute")
                .build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit Milo")
                .build(app)?;
            let menu = MenuBuilder::new(app)
                .item(&move_item)
                .item(&mute_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(true);

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon).icon_as_template(true);
            }

            let muted = Arc::new(AtomicBool::new(false));
            let muted_clone = muted.clone();
            let mute_item_clone = mute_item.clone();
            let app_handle = app.handle().clone();
            let window_clone = window.clone();

            tray_builder = tray_builder.on_menu_event(move |_tray, event| {
                match event.id().as_ref() {
                    "move_screen" => {
                        move_to_next_monitor(&window_clone);
                    }
                    "mute" => {
                        let was_muted = muted_clone.fetch_xor(true, Ordering::Relaxed);
                        let is_now_muted = !was_muted;
                        let _ = mute_item_clone.set_text(if is_now_muted {
                            "Unmute"
                        } else {
                            "Mute"
                        });
                        let _ = app_handle.emit("mute-toggled", is_now_muted);
                    }
                    "quit" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                }
            });

            tray_builder.build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
