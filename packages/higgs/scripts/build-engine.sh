#!/usr/bin/env bash
# 엔진(engine/)을 WASM 으로 짓고 wasm/ 의 파일을 바꾼다. 엔진의 Rust 를 고쳤을 때만 돌리고, 바뀐 wasm/ 을 함께 커밋한다.
# 필요한 것: rustup(engine/rust-toolchain.toml 이 버전과 wasm32 대상을 정한다), wasm-bindgen-cli 0.2.130
#   cargo install wasm-bindgen-cli --version 0.2.130 --locked
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here/engine"
cargo build -p higgs-wasm --target wasm32-unknown-unknown --release
target="${CARGO_TARGET_DIR:-$here/engine/target}"
wasm-bindgen --target experimental-nodejs-module --out-dir "$here/wasm" "$target/wasm32-unknown-unknown/release/higgs_wasm.wasm"
rm -f "$here/wasm/package.json"
