mod lyrics;

use lyrics::{fetch_all_candidates, NativeLyricsResponse};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformInfo {
    platform: &'static str,
    is_mobile: bool,
    app_version: &'static str,
}

#[tauri::command]
async fn fetch_lyrics_native(
    title: String,
    artist: String,
    duration: Option<f64>,
    video_id: Option<String>,
) -> Result<NativeLyricsResponse, String> {
    Ok(fetch_all_candidates(title, artist, duration, video_id).await)
}

#[tauri::command]
fn get_platform_info() -> PlatformInfo {
    PlatformInfo {
        platform: std::env::consts::OS,
        is_mobile: cfg!(any(target_os = "android", target_os = "ios")),
        app_version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
async fn open_youtube_login(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

        if let Some(existing) = app.get_webview_window("youtube-login") {
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(());
        }

        let login_url =
            "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com"
                .parse()
                .map_err(|e| format!("Invalid URL: {}", e))?;

        WebviewWindowBuilder::new(&app, "youtube-login", WebviewUrl::External(login_url))
            .title("Login YouTube Music — Cadence")
            .inner_size(520.0, 740.0)
            .resizable(true)
            .center()
            .build()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        return Err("mobile_external_required".to_string());
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    Ok(())
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        window.minimize().map_err(|e| e.to_string())?;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
    }
    Ok(())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if window.is_maximized().unwrap_or(false) {
            window.unmaximize().map_err(|e| e.to_string())?;
        } else {
            window.maximize().map_err(|e| e.to_string())?;
        }
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
    }
    Ok(())
}

#[tauri::command]
fn window_close(window: tauri::Window) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        window.close().map_err(|e| e.to_string())?;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            fetch_lyrics_native,
            get_platform_info,
            open_youtube_login,
            window_minimize,
            window_toggle_maximize,
            window_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cadence Tauri application");
}
