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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| Ok(paths::init(app.handle())?))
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
        ])
        .run(tauri::generate_context!())
        .expect("gagal menjalankan Simple VE");
}
