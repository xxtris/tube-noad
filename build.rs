fn main() {
    #[cfg(target_os = "windows")]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/icon.ico");
        res.set("ProductName", "TubeNoad");
        res.set(
            "FileDescription",
            "TubeNoad - Ad-free YouTube desktop app built in Rust",
        );
        if let Err(e) = res.compile() {
            eprintln!("Warning: failed to embed Windows resource/icon: {e}");
        }
    }
}
