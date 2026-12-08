use base64::{engine::general_purpose::STANDARD, Engine as _};
use sbv2_core::tts::{SynthesizeOptions, TTSModelHolder};
use serde::Deserialize;
use serde_json::{json, Value};
use std::error::Error;
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;

#[derive(Deserialize)]
struct Request {
    text: String,
}

fn reply(output: &mut impl Write, message: Value) -> io::Result<()> {
    writeln!(output, "{message}")?;
    output.flush()
}

fn main() -> Result<(), Box<dyn Error>> {
    let runtime = std::env::args_os()
        .nth(1)
        .ok_or("Missing ONNX Runtime path")?;
    ort::init_from(PathBuf::from(runtime).to_string_lossy()).commit()?;
    let mut output = io::stdout().lock();
    let mut model =
        TTSModelHolder::new(fs::read("deberta.onnx")?, fs::read("tokenizer.json")?, None)?;
    model.load_sbv2file("tsukuyomi", fs::read("tsukuyomi.sbv2")?)?;
    reply(&mut output, json!({"state": "ready"}))?;

    for line in io::stdin().lock().lines() {
        let request = serde_json::from_str::<Request>(&line?)?;
        let options = SynthesizeOptions {
            length_scale: 1.0 / 0.9,
            ..Default::default()
        };
        match model.easy_synthesize("tsukuyomi", &request.text, 0, 0, options) {
            Ok(wav) => reply(&mut output, json!({"wav": STANDARD.encode(wav)}))?,
            Err(error) => {
                eprintln!("{error}");
                reply(&mut output, json!({"error": "Style-Bert-VITS2 朗读失败。"}))?;
            }
        }
    }
    Ok(())
}
