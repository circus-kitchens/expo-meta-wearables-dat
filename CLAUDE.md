# CLAUDE.md

Expo native module for Meta Wearables DAT SDK 0.9 (iOS + Android). Web stubs throw "not supported".

## Commands

Use **pnpm** (enforced). Scripts delegate to `expo-module` CLI.

```bash
pnpm build    # TS → build/
pnpm test     # Jest (4-project: iOS/Android/Web/Node)
pnpm lint     # ESLint
```

## Structure

- `src/` — TS API: module (`EMWDATModule.ts`), types, `useMetaWearables` hook, `EMWDATStreamView` native view. Web stubs in `.web.ts` files.
- `ios/` — Swift: `EMWDATModule.swift` (module def), `WearablesManager.swift` + `CameraManager.swift` (@MainActor singletons), `EMWDATStreamView.swift` (video), `HEVCDecoder.swift`, `EMWDATAppDelegateSubscriber.swift` (deep links).
- `android/` — Kotlin: `EMWDATModule.kt` (module def), `WearablesManager.kt` + `CameraManager.kt` (singletons), `MockDeviceManager.kt`, `EMWDATView.kt` (video), `EMWDATLogger.kt`. SDK resolved from GitHub Packages Maven.
- `plugin/` — Config plugin: Info.plist, Xcode, Podfile setup for iOS; AndroidManifest meta-data + intent-filter for Android. Entry: `app.plugin.js`.
- `example/` — Standalone Expo app with own `node_modules`. Linked via metro `watchFolders`.

## SDK Docs

- Online: https://wearables.developer.meta.com/docs/develop
- Full text reference (guides + both platforms' API listings):
  `curl "https://wearables.developer.meta.com/llms.txt?full=true&product=dat"`
- Reference pages are server-rendered HTML and can be fetched directly, e.g.
  `https://wearables.developer.meta.com/docs/reference/android/dat/0.9/com_meta_wearable_dat_camera_stream`
  (aggressively rate-limited — it starts returning a login wall after a couple dozen requests)
- Upstream repos ship agent skills under `plugins/mwdat-{ios,android}/skills/`, mirrored here in
  `.claude/skills/` and `.cursor/rules/`
- **Authoritative iOS API**: the `.swiftinterface` files inside the XCFrameworks on the release tag:
  `gh api "repos/facebook/meta-wearables-dat-ios/contents/MWDATCore.xcframework/ios-arm64/MWDATCore.framework/Modules/MWDATCore.swiftmodule/arm64-apple-ios.swiftinterface?ref=0.9.0" --jq .content | base64 -d`

## Key Patterns

- Module name: `"EMWDAT"` across all platforms
- iOS managers decoupled from ExpoModulesCore via callback closures
- Platform files use `.web.ts`/`.web.tsx` suffix (Metro/webpack resolved)
- Trust `.swiftinterface` over docs — the guides lag the SDK
- Session-based streaming through the consolidated camera capability:
  `createSession()` → `DeviceSession` → `addCamera(config:)` → `Camera` → `camera.stream`
- `Stream.start()`/`.stop()` and `Camera.stop()` are **sync** (async since 0.8); `.capturePhoto()` is sync
- Stopping the `Camera` cascades to its `Stream`; stopping the `DeviceSession` cascades to both
- `DeviceSessionState`: idle → starting → started → paused → stopping → stopped (terminal)
- `StreamState` differs per platform — iOS has `waitingForDevice`, Android has `started` + `closed`
- iOS publisher subscriptions use `.listen { }` (SDK extension → `AnyListenerToken`)
- Android returns `DatResult<T, E>` everywhere — handle both paths, never `getOrThrow()`
- iOS deployment target is **17.2** (raised from 15.2 in SDK 0.9)
- Swift enums: `@frozen` ones need exhaustive switches with no `@unknown default`; non-frozen ones
  (`StreamError`, `DeviceType`, `PermissionStatus`, `Compatibility`, …) require `@unknown default`

## Conventions

- Conventional Commits (commitlint + husky). Releases via semantic-release on `main`.
