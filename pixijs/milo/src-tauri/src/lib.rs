use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{
    CheckMenuItem, CheckMenuItemBuilder, Menu, MenuBuilder, MenuItem, MenuItemBuilder,
    SubmenuBuilder,
};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager, Runtime};
use tauri_plugin_positioner::{Position, WindowExt};

const BASE_WIDTH: f64 = 700.0;
const BASE_HEIGHT: f64 = 500.0;

// --- Persistent config ---

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct SavedReminderState {
    id: String,
    enabled: bool,
    value: u32,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct SavedCustomReminderState {
    slot: usize,
    name: String,
    hour: u32,
    repeat: u32,
    enabled: bool,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct Config {
    muted: bool,
    size_factor: f64,
    reminders: Vec<SavedReminderState>,
    custom_reminders: Vec<SavedCustomReminderState>,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            muted: false,
            size_factor: 1.0,
            reminders: vec![
                SavedReminderState {
                    id: "reminder_call_it_day".to_string(),
                    enabled: true,
                    value: 16,
                },
                SavedReminderState {
                    id: "reminder_rest".to_string(),
                    enabled: true,
                    value: 60,
                },
                SavedReminderState {
                    id: "reminder_water".to_string(),
                    enabled: true,
                    value: 60,
                },
            ],
            custom_reminders: vec![],
        }
    }
}

struct ConfigState(Mutex<Config>);

fn config_path<R: Runtime>(handle: &tauri::AppHandle<R>) -> std::path::PathBuf {
    handle
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."))
        .join("config.json")
}

fn load_config<R: Runtime>(handle: &tauri::AppHandle<R>) -> Config {
    let path = config_path(handle);
    match std::fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str(&content).unwrap_or_default(),
        Err(_) => Config::default(),
    }
}

fn save_config<R: Runtime>(handle: &tauri::AppHandle<R>, config: &Config) {
    let path = config_path(handle);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(config) {
        let _ = std::fs::write(&path, json);
    }
}

#[tauri::command]
fn get_config(state: tauri::State<ConfigState>) -> Config {
    state.0.lock().unwrap().clone()
}

// --- Menu event payloads ---

#[derive(serde::Serialize, Clone)]
struct ReminderConfigEvent {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<u32>,
}

#[derive(serde::Serialize, Clone)]
struct CustomRenameEvent {
    slot: usize,
    name: String,
}

#[derive(serde::Serialize, Clone)]
struct CustomAddedEvent {
    slot: usize,
    name: String,
}

#[derive(serde::Serialize, Clone)]
struct CustomRemovedEvent {
    slot: usize,
}

#[derive(serde::Serialize, Clone)]
struct CustomReminderEvent {
    slot: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hour: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    repeat: Option<u32>,
}

struct ReminderMenuGroup<R: Runtime> {
    frontend_id: String,
    submenu: tauri::menu::Submenu<R>,
    toggle: CheckMenuItem<R>,
    time_items: Vec<(u32, CheckMenuItem<R>)>,
    label_prefix: String,
    format_value: fn(u32) -> String,
}

struct CustomSlot<R: Runtime> {
    slot: usize,
    name: Arc<Mutex<String>>,
    submenu: tauri::menu::Submenu<R>,
    toggle: CheckMenuItem<R>,
    rename: MenuItem<R>,
    remove: MenuItem<R>,
    time_submenu: tauri::menu::Submenu<R>,
    hour_items: Vec<(u32, CheckMenuItem<R>)>,
    repeat_submenu: tauri::menu::Submenu<R>,
    repeat_items: Vec<(u32, CheckMenuItem<R>)>,
    current_hour: AtomicU32,
    current_repeat: AtomicU32,
}

struct MenuState<R: Runtime> {
    app_handle: tauri::AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    mute_item: MenuItem<R>,
    muted: AtomicBool,
    size_items: Vec<(f64, CheckMenuItem<R>)>,
    reminders: Vec<ReminderMenuGroup<R>>,
    custom_slots: Arc<Mutex<Vec<CustomSlot<R>>>>,
    menu: Menu<R>,
    next_slot_id: AtomicU32,
}

impl<R: Runtime> MenuState<R> {
    fn snapshot_config(&self) -> Config {
        let muted = self.muted.load(Ordering::Relaxed);

        let size_factor = self
            .size_items
            .iter()
            .find(|(_, item)| item.is_checked().unwrap_or(false))
            .map(|(f, _)| *f)
            .unwrap_or(1.0);

        let reminders = self
            .reminders
            .iter()
            .map(|group| {
                let enabled = group.toggle.is_checked().unwrap_or(true);
                let value = group
                    .time_items
                    .iter()
                    .find(|(_, item)| item.is_checked().unwrap_or(false))
                    .map(|(v, _)| *v)
                    .unwrap_or(0);
                SavedReminderState {
                    id: group.frontend_id.clone(),
                    enabled,
                    value,
                }
            })
            .collect();

        let slots = self.custom_slots.lock().unwrap();
        let custom_reminders = slots
            .iter()
            .map(|s| SavedCustomReminderState {
                slot: s.slot,
                name: s.name.lock().unwrap().clone(),
                hour: s.current_hour.load(Ordering::Relaxed),
                repeat: s.current_repeat.load(Ordering::Relaxed),
                enabled: s.toggle.is_checked().unwrap_or(false),
            })
            .collect();

        Config {
            muted,
            size_factor,
            reminders,
            custom_reminders,
        }
    }

    fn save(&self) {
        let config = self.snapshot_config();
        let state = self.app_handle.state::<ConfigState>();
        *state.0.lock().unwrap() = config.clone();
        save_config(&self.app_handle, &config);
    }

    fn handle_event(&self, id: &str) {
        if id == "move_screen" {
            move_to_next_monitor(&self.window);
            return;
        }

        if id == "mute" {
            let was_muted = self.muted.fetch_xor(true, Ordering::Relaxed);
            let is_now_muted = !was_muted;
            let _ = self.mute_item.set_text(if is_now_muted {
                "Unmute"
            } else {
                "Mute"
            });
            let _ = self.app_handle.emit("mute-toggled", is_now_muted);
            self.save();
            return;
        }

        if let Some(factor) = self.find_size(id) {
            self.apply_size(id, factor);
            self.save();
            return;
        }

        if let Some(event) = self.handle_reminder(id) {
            let _ = self.app_handle.emit("reminder-config", event);
            self.save();
            return;
        }

        if id == "add_custom" {
            self.handle_add_custom();
            return;
        }

        // Scope the lock so it's dropped before save()
        let (custom_event, rename_started) = {
            let slots = self.custom_slots.lock().unwrap();
            let ce = handle_custom_locked(&slots, id);
            let rs = ce.is_none() && self.try_start_rename(&slots, id);
            (ce, rs)
        };

        if let Some(event) = custom_event {
            let _ = self.app_handle.emit("custom-reminder-config", event);
            self.save();
            return;
        }

        if rename_started {
            // Save happens inside the spawned rename thread
            return;
        }

        if self.handle_remove_custom(id) {
            self.save();
            return;
        }

        if id == "quit" {
            self.app_handle.exit(0);
        }
    }

    fn find_size(&self, id: &str) -> Option<f64> {
        self.size_items
            .iter()
            .find(|(_, item)| item.id().as_ref() == id)
            .map(|(f, _)| *f)
    }

    fn apply_size(&self, id: &str, factor: f64) {
        for (_, item) in &self.size_items {
            let _ = item.set_checked(item.id().as_ref() == id);
        }
        let width = BASE_WIDTH * factor;
        let height = BASE_HEIGHT * factor;
        let _ = self.window.set_size(tauri::LogicalSize::new(width, height));
        reposition_bottom_right(&self.window, width, height);
        let _ = self.app_handle.emit("size-changed", factor);
    }

    fn handle_reminder(&self, id: &str) -> Option<ReminderConfigEvent> {
        for group in &self.reminders {
            if group.toggle.id().as_ref() == id {
                let enabled = group.toggle.is_checked().unwrap_or(true);
                return Some(ReminderConfigEvent {
                    id: group.frontend_id.clone(),
                    enabled: Some(enabled),
                    value: None,
                });
            }

            for (value, item) in &group.time_items {
                if item.id().as_ref() == id {
                    for (_, i) in &group.time_items {
                        let _ = i.set_checked(i.id().as_ref() == id);
                    }
                    let label =
                        format!("{} ({})", group.label_prefix, (group.format_value)(*value));
                    let _ = group.submenu.set_text(&label);
                    return Some(ReminderConfigEvent {
                        id: group.frontend_id.clone(),
                        enabled: None,
                        value: Some(*value),
                    });
                }
            }
        }
        None
    }

    fn try_start_rename(&self, slots: &[CustomSlot<R>], id: &str) -> bool {
        let slot = match slots.iter().find(|s| s.rename.id().as_ref() == id) {
            Some(s) => s,
            None => return false,
        };

        let name_arc = Arc::clone(&slot.name);
        let submenu = slot.submenu.clone();
        let toggle = slot.toggle.clone();
        let current_hour = slot.current_hour.load(Ordering::Relaxed);
        let current_repeat = slot.current_repeat.load(Ordering::Relaxed);
        let slot_idx = slot.slot;
        let app_handle = self.app_handle.clone();

        let current_name = name_arc.lock().unwrap().clone();
        std::thread::spawn(move || {
            if let Some(new_name) = run_text_dialog("Enter reminder name:", &current_name) {
                *name_arc.lock().unwrap() = new_name.clone();

                let enabled = toggle.is_checked().unwrap_or(false);
                let label = if enabled {
                    format!(
                        "{} ({}, {})",
                        new_name,
                        format_hour(current_hour),
                        format_repeat(current_repeat)
                    )
                } else {
                    format!("{} (Off)", new_name)
                };
                let _ = submenu.set_text(&label);

                let _ = app_handle.emit(
                    "custom-reminder-name",
                    CustomRenameEvent {
                        slot: slot_idx,
                        name: new_name.clone(),
                    },
                );

                // Save config with updated name
                let cfg_state = app_handle.state::<ConfigState>();
                let mut cfg = cfg_state.0.lock().unwrap();
                if let Some(cr) = cfg.custom_reminders.iter_mut().find(|cr| cr.slot == slot_idx) {
                    cr.name = new_name;
                }
                let cfg_clone = cfg.clone();
                drop(cfg);
                save_config(&app_handle, &cfg_clone);
            }
        });
        true
    }

    fn handle_add_custom(&self) {
        let app_handle = self.app_handle.clone();
        let menu = self.menu.clone();
        let custom_slots = Arc::clone(&self.custom_slots);
        let slot_id = self.next_slot_id.fetch_add(1, Ordering::Relaxed) as usize;

        std::thread::spawn(move || {
            let name = match run_text_dialog("Enter reminder name:", "") {
                Some(n) => n,
                None => return,
            };

            let ah = app_handle.clone();
            let name2 = name.clone();
            let _ = app_handle.run_on_main_thread(move || {
                let slot = match build_custom_slot(&ah, slot_id, &name2, false, 9, 0) {
                    Ok(s) => s,
                    Err(_) => return,
                };

                // Insert before the quit separator (second-to-last item = separator, last = quit)
                let items = menu.items().unwrap_or_default();
                let pos = items.len().saturating_sub(2);
                let _ = menu.insert(&slot.submenu, pos);

                let _ = ah.emit(
                    "custom-reminder-added",
                    CustomAddedEvent {
                        slot: slot_id,
                        name: name2,
                    },
                );

                let mut slots = custom_slots.lock().unwrap();
                slots.push(slot);

                // Save config with new custom slot
                let cfg_state = ah.state::<ConfigState>();
                let mut cfg = cfg_state.0.lock().unwrap();
                cfg.custom_reminders = slots
                    .iter()
                    .map(|s| SavedCustomReminderState {
                        slot: s.slot,
                        name: s.name.lock().unwrap().clone(),
                        hour: s.current_hour.load(Ordering::Relaxed),
                        repeat: s.current_repeat.load(Ordering::Relaxed),
                        enabled: s.toggle.is_checked().unwrap_or(false),
                    })
                    .collect();
                let cfg_clone = cfg.clone();
                drop(cfg);
                drop(slots);
                save_config(&ah, &cfg_clone);
            });
        });
    }

    fn handle_remove_custom(&self, id: &str) -> bool {
        let mut slots = self.custom_slots.lock().unwrap();
        let idx = match slots.iter().position(|s| s.remove.id().as_ref() == id) {
            Some(i) => i,
            None => return false,
        };

        let slot = slots.remove(idx);
        let _ = self.menu.remove(&slot.submenu);
        let _ = self.app_handle.emit(
            "custom-reminder-removed",
            CustomRemovedEvent { slot: slot.slot },
        );
        let _ = self.app_handle.emit(
            "custom-reminder-config",
            CustomReminderEvent {
                slot: slot.slot,
                enabled: Some(false),
                hour: None,
                repeat: None,
            },
        );
        true
    }
}

fn handle_custom_locked<R: Runtime>(
    slots: &[CustomSlot<R>],
    id: &str,
) -> Option<CustomReminderEvent> {
    for slot in slots {
        if slot.toggle.id().as_ref() == id {
            let enabled = slot.toggle.is_checked().unwrap_or(false);
            update_custom_title(slot);
            return Some(CustomReminderEvent {
                slot: slot.slot,
                enabled: Some(enabled),
                hour: None,
                repeat: None,
            });
        }

        for (hour, item) in &slot.hour_items {
            if item.id().as_ref() == id {
                for (_, i) in &slot.hour_items {
                    let _ = i.set_checked(i.id().as_ref() == id);
                }
                slot.current_hour.store(*hour, Ordering::Relaxed);
                let _ = slot
                    .time_submenu
                    .set_text(&format!("Time ({})", format_hour(*hour)));
                update_custom_title(slot);
                return Some(CustomReminderEvent {
                    slot: slot.slot,
                    enabled: None,
                    hour: Some(*hour),
                    repeat: None,
                });
            }
        }

        for (repeat, item) in &slot.repeat_items {
            if item.id().as_ref() == id {
                for (_, i) in &slot.repeat_items {
                    let _ = i.set_checked(i.id().as_ref() == id);
                }
                slot.current_repeat.store(*repeat, Ordering::Relaxed);
                let _ = slot
                    .repeat_submenu
                    .set_text(&format!("Repeat ({})", format_repeat(*repeat)));
                update_custom_title(slot);
                return Some(CustomReminderEvent {
                    slot: slot.slot,
                    enabled: None,
                    hour: None,
                    repeat: Some(*repeat),
                });
            }
        }
    }
    None
}

fn update_custom_title<R: Runtime>(slot: &CustomSlot<R>) {
    let enabled = slot.toggle.is_checked().unwrap_or(false);
    let name = slot.name.lock().unwrap().clone();
    let label = if enabled {
        let hour = slot.current_hour.load(Ordering::Relaxed);
        let repeat = slot.current_repeat.load(Ordering::Relaxed);
        format!("{} ({}, {})", name, format_hour(hour), format_repeat(repeat))
    } else {
        format!("{} (Off)", name)
    };
    let _ = slot.submenu.set_text(&label);
}

fn run_text_dialog(prompt: &str, default: &str) -> Option<String> {
    let escaped = default.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!(
        "display dialog \"{}\" default answer \"{}\"",
        prompt, escaped
    );
    let output = std::process::Command::new("osascript")
        .arg("-e")
        .arg(&script)
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let pos = stdout.find("text returned:")?;
    let name = stdout[pos + 14..].trim().to_string();
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

fn build_reminder_group<R: Runtime>(
    manager: &impl Manager<R>,
    frontend_id: &str,
    label_prefix: &str,
    menu_id: &str,
    options: &[(u32, &str)],
    initial_value: u32,
    format_fn: fn(u32) -> String,
    initial_enabled: bool,
) -> Result<ReminderMenuGroup<R>, Box<dyn std::error::Error>> {
    let toggle = CheckMenuItemBuilder::with_id(format!("{}_toggle", menu_id), "Enabled")
        .checked(initial_enabled)
        .build(manager)?;

    let mut time_items = Vec::new();
    for (value, label) in options {
        let item = CheckMenuItemBuilder::with_id(format!("{}_{}", menu_id, value), *label)
            .checked(*value == initial_value)
            .build(manager)?;
        time_items.push((*value, item));
    }

    let submenu_label = if initial_enabled {
        format!("{} ({})", label_prefix, format_fn(initial_value))
    } else {
        format!("{} (Off)", label_prefix)
    };
    let mut sb = SubmenuBuilder::with_id(manager, menu_id, submenu_label)
        .item(&toggle)
        .separator();

    for (_, item) in &time_items {
        sb = sb.item(item);
    }

    let submenu = sb.build()?;

    Ok(ReminderMenuGroup {
        frontend_id: frontend_id.to_string(),
        submenu,
        toggle,
        time_items,
        label_prefix: label_prefix.to_string(),
        format_value: format_fn,
    })
}

fn build_custom_slot<R: Runtime>(
    manager: &impl Manager<R>,
    slot: usize,
    name: &str,
    initial_enabled: bool,
    initial_hour: u32,
    initial_repeat: u32,
) -> Result<CustomSlot<R>, Box<dyn std::error::Error>> {
    let prefix = format!("custom_{}", slot);

    let toggle = CheckMenuItemBuilder::with_id(format!("{}_toggle", prefix), "Enabled")
        .checked(initial_enabled)
        .build(manager)?;

    let rename =
        MenuItemBuilder::with_id(format!("{}_rename", prefix), "Rename...").build(manager)?;

    let remove =
        MenuItemBuilder::with_id(format!("{}_remove", prefix), "Remove").build(manager)?;

    let mut hour_items = Vec::new();
    for h in 0..24u32 {
        let label = format_hour(h);
        let item = CheckMenuItemBuilder::with_id(format!("{}_h_{}", prefix, h), &label)
            .checked(h == initial_hour)
            .build(manager)?;
        hour_items.push((h, item));
    }

    let time_label = format!("Time ({})", format_hour(initial_hour));
    let mut time_sb =
        SubmenuBuilder::with_id(manager, format!("{}_time", prefix), &time_label);
    for (_, item) in &hour_items {
        time_sb = time_sb.item(item);
    }
    let time_submenu = time_sb.build()?;

    let repeat_options: &[(u32, &str)] = &[
        (0, "Once a day"),
        (60, "Every 1h"),
        (120, "Every 2h"),
        (180, "Every 3h"),
    ];
    let mut repeat_items = Vec::new();
    for (value, label) in repeat_options {
        let item = CheckMenuItemBuilder::with_id(format!("{}_r_{}", prefix, value), *label)
            .checked(*value == initial_repeat)
            .build(manager)?;
        repeat_items.push((*value, item));
    }

    let repeat_label = format!("Repeat ({})", format_repeat(initial_repeat));
    let mut repeat_sb = SubmenuBuilder::with_id(
        manager,
        format!("{}_repeat", prefix),
        &repeat_label,
    );
    for (_, item) in &repeat_items {
        repeat_sb = repeat_sb.item(item);
    }
    let repeat_submenu = repeat_sb.build()?;

    let submenu_label = if initial_enabled {
        format!(
            "{} ({}, {})",
            name,
            format_hour(initial_hour),
            format_repeat(initial_repeat)
        )
    } else {
        format!("{} (Off)", name)
    };
    let submenu = SubmenuBuilder::with_id(manager, &prefix, &submenu_label)
        .item(&toggle)
        .separator()
        .item(&time_submenu)
        .item(&repeat_submenu)
        .separator()
        .item(&rename)
        .item(&remove)
        .build()?;

    Ok(CustomSlot {
        slot,
        name: Arc::new(Mutex::new(name.to_string())),
        submenu,
        toggle,
        rename,
        remove,
        time_submenu,
        hour_items,
        repeat_submenu,
        repeat_items,
        current_hour: AtomicU32::new(initial_hour),
        current_repeat: AtomicU32::new(initial_repeat),
    })
}

fn format_hour(h: u32) -> String {
    if h == 0 {
        "12:00 AM".to_string()
    } else if h == 12 {
        "12:00 PM".to_string()
    } else if h > 12 {
        format!("{}:00 PM", h - 12)
    } else {
        format!("{}:00 AM", h)
    }
}

fn format_interval(minutes: u32) -> String {
    if minutes < 60 {
        format!("Every {}min", minutes)
    } else {
        format!("Every {}h", minutes / 60)
    }
}

fn format_repeat(minutes: u32) -> String {
    if minutes == 0 {
        "Daily".to_string()
    } else {
        format_interval(minutes)
    }
}

fn reposition_bottom_right<R: Runtime>(
    window: &tauri::WebviewWindow<R>,
    logical_width: f64,
    logical_height: f64,
) {
    if let Ok(Some(monitor)) = window.current_monitor() {
        let monitor_pos = monitor.position();
        let monitor_size = monitor.size();
        let scale = monitor.scale_factor();

        let phys_width = (logical_width * scale) as i32;
        let phys_height = (logical_height * scale) as i32;

        let x = monitor_pos.x + monitor_size.width as i32 - phys_width;
        let y = monitor_pos.y + monitor_size.height as i32 - phys_height;

        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

fn move_to_next_monitor<R: Runtime>(window: &tauri::WebviewWindow<R>) {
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
    let current_idx = monitors
        .iter()
        .position(|m| m.position() == current_pos && m.size() == current_size);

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
        .invoke_handler(tauri::generate_handler![get_config])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Load persisted config
            let config = load_config(app.handle());
            app.manage(ConfigState(Mutex::new(config.clone())));

            let window = app.get_webview_window("main").unwrap();

            // Apply saved size before showing
            if (config.size_factor - 1.0).abs() > 0.01 {
                let width = BASE_WIDTH * config.size_factor;
                let height = BASE_HEIGHT * config.size_factor;
                let _ = window.set_size(tauri::LogicalSize::new(width, height));
            }

            let _ = window.move_window(Position::BottomRight);
            window.show().unwrap();
            window.set_ignore_cursor_events(true).unwrap();

            // Menu items
            let move_item =
                MenuItemBuilder::with_id("move_screen", "Move to other screen").build(app)?;
            let mute_label = if config.muted { "Unmute" } else { "Mute" };
            let mute_item = MenuItemBuilder::with_id("mute", mute_label).build(app)?;

            let saved_size = config.size_factor;
            let size_normal = CheckMenuItemBuilder::with_id("size_normal", "Normal size")
                .checked((saved_size - 1.0).abs() < 0.01)
                .build(app)?;
            let size_half = CheckMenuItemBuilder::with_id("size_half", "Small (1/2)")
                .checked((saved_size - 0.5).abs() < 0.01)
                .build(app)?;
            let size_third = CheckMenuItemBuilder::with_id("size_third", "Tiny (1/3)")
                .checked((saved_size - 1.0 / 3.0).abs() < 0.01)
                .build(app)?;

            // Reminder submenus — use saved enabled/value
            let saved_cid = config
                .reminders
                .iter()
                .find(|r| r.id == "reminder_call_it_day");
            let cid_enabled = saved_cid.map(|r| r.enabled).unwrap_or(true);
            let cid_value = saved_cid.map(|r| r.value).unwrap_or(16);

            let cid_options: Vec<(u32, String)> =
                (0..24).map(|h| (h, format_hour(h))).collect();
            let cid_refs: Vec<(u32, &str)> =
                cid_options.iter().map(|(h, s)| (*h, s.as_str())).collect();
            let cid = build_reminder_group(
                app,
                "reminder_call_it_day",
                "Call it a day",
                "cid",
                &cid_refs,
                cid_value,
                format_hour,
                cid_enabled,
            )?;

            let saved_rest = config.reminders.iter().find(|r| r.id == "reminder_rest");
            let rest_enabled = saved_rest.map(|r| r.enabled).unwrap_or(true);
            let rest_value = saved_rest.map(|r| r.value).unwrap_or(60);
            let rest = build_reminder_group(
                app,
                "reminder_rest",
                "Take a rest",
                "rest",
                &[(60, "Every 1h"), (120, "Every 2h"), (180, "Every 3h")],
                rest_value,
                format_interval,
                rest_enabled,
            )?;

            let saved_water = config.reminders.iter().find(|r| r.id == "reminder_water");
            let water_enabled = saved_water.map(|r| r.enabled).unwrap_or(true);
            let water_value = saved_water.map(|r| r.value).unwrap_or(60);
            let water = build_reminder_group(
                app,
                "reminder_water",
                "Drink water",
                "water",
                &[(60, "Every 1h"), (120, "Every 2h"), (180, "Every 3h")],
                water_value,
                format_interval,
                water_enabled,
            )?;

            // Restore custom slots from saved config
            let mut custom_slots_vec = Vec::new();
            let mut max_slot_id: usize = 0;
            for cr in &config.custom_reminders {
                let slot =
                    build_custom_slot(app, cr.slot, &cr.name, cr.enabled, cr.hour, cr.repeat)?;
                if cr.slot >= max_slot_id {
                    max_slot_id = cr.slot + 1;
                }
                custom_slots_vec.push(slot);
            }

            let add_custom_item =
                MenuItemBuilder::with_id("add_custom", "Add reminder...").build(app)?;

            let quit_item = MenuItemBuilder::with_id("quit", "Quit Milo").build(app)?;

            let mut menu_builder = MenuBuilder::new(app)
                .item(&move_item)
                .item(&mute_item)
                .separator()
                .item(&size_normal)
                .item(&size_half)
                .item(&size_third)
                .separator()
                .item(&cid.submenu)
                .item(&rest.submenu)
                .item(&water.submenu)
                .separator();

            for cs in &custom_slots_vec {
                menu_builder = menu_builder.item(&cs.submenu);
            }

            let menu = menu_builder
                .item(&add_custom_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(true);

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon).icon_as_template(true);
            }

            let state = MenuState {
                app_handle: app.handle().clone(),
                window: window.clone(),
                mute_item: mute_item.clone(),
                muted: AtomicBool::new(config.muted),
                size_items: vec![
                    (1.0, size_normal),
                    (0.5, size_half),
                    (1.0 / 3.0, size_third),
                ],
                reminders: vec![cid, rest, water],
                custom_slots: Arc::new(Mutex::new(custom_slots_vec)),
                menu,
                next_slot_id: AtomicU32::new(max_slot_id as u32),
            };

            tray_builder = tray_builder.on_menu_event(move |_tray, event| {
                state.handle_event(event.id().as_ref());
            });

            tray_builder.build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
