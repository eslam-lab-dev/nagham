use std::ffi::CString;
use std::os::raw::c_char;

#[no_mangle]
pub extern "system" fn Java_com_shofy_app_RustCore_version(_env: *mut std::ffi::c_void, _cls: *mut std::ffi::c_void) -> *mut c_char {
    CString::new("SHO-fy core 0.1.0 (Rust)").unwrap().into_raw()
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn ANativeActivity_onCreate() {}
