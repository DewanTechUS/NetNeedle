// Hides the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod meter;

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

use meter::{Counters, Sampler};

const TRAY_ID: &str = "meter";

/// Called by the monitor screen about once a second.
#[tauri::command]
fn net_counters(sampler: tauri::State<'_, Mutex<Sampler>>) -> Counters {
    sampler.lock().map(|mut s| s.sample()).unwrap_or_default()
}

fn show_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .manage(Mutex::new(Sampler::new()))
        .invoke_handler(tauri::generate_handler![net_counters])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open NetNeedle", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit NetNeedle", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;

            let mut tray = TrayIconBuilder::with_id(TRAY_ID)
                .tooltip("NetNeedle")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Live speed in the tray, once a second, on its own sampler.
            let handle = app.handle().clone();
            thread::spawn(move || {
                let mut sampler = Sampler::new();
                let mut last = sampler.sample();
                loop {
                    thread::sleep(Duration::from_secs(1));
                    let now = sampler.sample();
                    let secs = ((now.t - last.t) / 1000.0).max(0.001);
                    let down = now.rx.saturating_sub(last.rx) as f64 / secs;
                    let up = now.tx.saturating_sub(last.tx) as f64 / secs;
                    last = now;

                    let Some(tray) = handle.tray_by_id(TRAY_ID) else { continue };
                    let text = format!("↓ {}   ↑ {}", meter::format_rate(down), meter::format_rate(up));
                    let _ = tray.set_tooltip(Some(format!("NetNeedle\n{text}")));

                    // macOS shows text right in the menu bar; Windows and Linux get a
                    // tray icon that draws the download speed itself.
                    #[cfg(target_os = "macos")]
                    let _ = tray.set_title(Some(text));
                    #[cfg(not(target_os = "macos"))]
                    {
                        let (rgba, size) = meter::speed_icon(down);
                        let _ = tray.set_icon(Some(tauri::image::Image::new_owned(rgba, size, size)));
                    }
                }
            });
            Ok(())
        })
        // Closing the window keeps NetNeedle running in the tray, like other speed meters.
        // "Quit NetNeedle" in the tray menu exits completely.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("NetNeedle failed to start");
}
