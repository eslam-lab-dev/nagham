package com.shofy.app

object RustCore {
    init { try { System.loadLibrary("shofy_core") } catch (_: Throwable) {} }
    @JvmStatic external fun version(): String
}
