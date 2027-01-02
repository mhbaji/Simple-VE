mod assets;
mod export;
mod mcp;
mod media;
mod paths;
mod project;
mod settings;
mod sounds;
mod stt;
mod voice;

use tauri::{Emitter, Manager};

/// Tutup jendela preview. `window.close()` dari tampilan hanya mengosongkan isinya.
#[tauri::command]
fn close_preview(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("preview") {
        let _ = window.destroy();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            use tauri::webview::NewWindowResponse;
            use tauri::{WebviewUrl, WebviewWindowBuilder};

            paths::init(app.handle())?;
            // Jendela utama dibuat di sini supaya boleh membuka satu jendela anak
            // kosong (preview yang dilepas); alamat lain ditolak.
            let config = app.config().app.windows[0].clone();
            let handle = app.handle().clone();
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                // Tanpa CalculateNativeWinOcclusion, preview yang dilepas tetap jalan walau
                // tertutup jendela lain, dan boleh bersuara tanpa diklik dulu. Tiga yang pertama adalah bawaan Tauri.
                .additional_browser_args(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required",
                )
                .on_new_window(move |url, features| {
                    // Jendela dibuat lewat Tauri supaya bisa memuat file video dan audio lokal.
                    if url.as_str() != "about:blank" {
                        return NewWindowResponse::Deny;
                    }
                    let built = WebviewWindowBuilder::new(&handle, "preview", WebviewUrl::External(url))
                        .window_features(features)
                        .title("Preview - Simple VE")
                        .build();
                    match built {
                        Ok(window) => NewWindowResponse::Create { window },
                        Err(_) => NewWindowResponse::Deny,
                    }
                })
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if !matches!(event, tauri::WindowEvent::Destroyed) {
                return;
            }
            let app = window.app_handle();
            match window.label() {
                // Menutup jendela utama berarti menutup aplikasi.
                "main" => close_preview(app.clone()),
                "preview" => {
                    let _ = app.emit_to("main", "preview-ditutup", ());
                }
                _ => {}
            }
        })
        .manage(export::ExportState::default())
        .manage(stt::SttState::default())
        .manage(mcp::McpState::default())
        .invoke_handler(tauri::generate_handler![
            settings::get_settings,
            settings::save_settings,
            project::list_projects,
            project::load_project,
            project::save_project,
            project::set_session,
            project::get_session,
            project::allow_files,
            media::probe_media,
            media::make_thumbnail,
            media::make_proxy,
            media::audio_levels,
            project::read_srt,
            stt::transcribe,
            stt::cancel_transcribe,
            assets::list_assets,
            assets::rename_asset,
            assets::delete_asset,
            assets::render_asset,
            sounds::list_sounds,
            sounds::add_sound,
            sounds::rename_sound,
            sounds::delete_sound,
            sounds::generate_sfx,
            voice::list_voices,
            voice::create_voice,
            voice::delete_voice,
            voice::speak,
            voice::save_recording,
            voice::clean_audio,
            project::write_srt,
            export::start_export,
            export::cancel_export,
            export::render_frame,
            export::write_image,
            export::file_exists,
            export::reveal_file,
            mcp::mcp_set,
            mcp::mcp_reply,
            mcp::mcp_bridge_path,
            close_preview,
        ])
        .run(tauri::generate_context!())
        .expect("gagal menjalankan Simple VE");
}
