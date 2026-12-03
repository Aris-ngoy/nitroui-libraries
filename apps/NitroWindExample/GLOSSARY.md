# NitroWindExample glossary

Example app and on-device testbed for NitroWind.

## Language

**Showcase tab**:
One of the six top-level screens in the example app (`Basics`, `Themes`, `Variables`, `Responsive`, `Motion`, `Inspector`), each exercising a distinct area of NitroWind.
_Avoid_: page, demo screen, view

**More list**:
The overflow list UIKit creates on iPhone when an app has more than five **Showcase tabs**, placing `Motion` and `Inspector` behind a "More" tab.
_Avoid_: overflow menu, hidden tabs

**Demo block**:
A tappable showcase item on a **Showcase tab** paired with its class caption; tapping it sends its classes to the **Inspector**.
_Avoid_: card, sample, widget

**Inspector**:
The shared selection state and dedicated **Showcase tab** that displays the active classes, reactive dependencies, and cache signature of the currently selected **Demo block**.
_Avoid_: debugger, class viewer

**Harness suite**:
An on-device test suite executed inside the running example app on a simulator or emulator (`nitrowind`, `nitrowind-native`, `inspector`), distinct from headless unit tests.
_Avoid_: unit test, e2e test

**TouchProbe**:
The app-local native test module that synthesizes window-level touches for the **Harness suite** and relays **Transition diagnostics** triggers on Android.
_Avoid_: touch mock, test bridge

**Transition diagnostics**:
The dev-only ready and broadcast-trigger channel on Android used to drive cold-launch theme switches and capture step-level transition logs.
_Avoid_: debug logs, theme profiler

**Transition loop**:
The host-side Android diagnostic runner that repeats cold launches or **Harness suite** runs, optionally under guest or host CPU stress, and tallies animated, instant, timeout, and crash outcomes.
_Avoid_: stress script, benchmark runner

**Transition timeline**:
A per-generation breakdown of native and JS transition steps relative to a theme switch start, parsed from a **Transition loop** logcat capture.
_Avoid_: trace, log dump
