fn main() {
    println!("cargo:rerun-if-changed=assets/icon.ico");
    println!("cargo:rerun-if-changed=assets/icon_256.png");

    #[cfg(target_os = "windows")]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/icon.ico");
        res.set("ProductName", "TubeNoad");
        res.set(
            "FileDescription",
            "TubeNoad - Ad-free YouTube desktop app built in Rust",
        );
        res.compile()
            .expect("Failed to compile Windows icon/version resource");
    }
}
