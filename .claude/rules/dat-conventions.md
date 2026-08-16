---
description: Kotlin patterns, DatResult, coroutines/Flow, naming conventions for DAT SDK v0.9 Android development
---

# DAT SDK Conventions (Android, v0.9)

## Architecture

The SDK is organized into four modules:

- **mwdat-core**: Device discovery, registration, permissions, device selectors, session management
- **mwdat-camera**: Consolidated `Camera` capability, `Stream`, `VideoFrame`, photo capture
- **mwdat-display**: Display capability for Meta Ray-Ban Display glasses (not wrapped by this module)
- **mwdat-mockdevice**: MockDeviceKit for testing without hardware

## Session + Camera Model (v0.9)

Streaming is session-based, and streams live under a `Camera`. Create a `DeviceSession`, start it,
then attach the camera capability:

```kotlin
val session = Wearables.createSession(AutoDeviceSelector()).fold(
    onSuccess = { it },
    onFailure = { error, _ -> throw IllegalStateException(error.description) },
)
session.start()

val camera = session.addCamera(
    StreamConfiguration(VideoQuality.MEDIUM, frameRate = 24, compressVideo = false)
).fold(
    onSuccess = { it },
    onFailure = { error, _ -> throw IllegalStateException(error.description) },
)

// Explicit start is required — addCamera only registers the capability.
camera.stream.start().onFailure { error, _ -> throw IllegalStateException(error.description) }

// Collect from camera.stream.videoStream, camera.stream.state, camera.stream.errorStream
camera.stop()   // cascades to the stream and detaches from the session
session.stop()  // terminal — create a new session to stream again
```

`session.addCamera(...)` / `session.removeCamera()` are **extension functions** declared in
`com.meta.wearable.dat.camera` — import them explicitly.

`DeviceSessionState` lifecycle: `IDLE → STARTING → STARTED → PAUSED → STOPPING → STOPPED`
`StreamState` lifecycle: `STOPPED → STARTING → STARTED → STREAMING → PAUSED → STOPPING → STOPPED → CLOSED`
`CameraState` lifecycle: `STARTING → STARTED → STOPPING → STOPPED`

Only one camera can be attached per session — a second `addCamera` returns
`DeviceSessionError.CAPABILITY_ALREADY_ADDED`.

## Kotlin Patterns

- Use `suspend` functions for async operations — no callbacks
- Use `StateFlow` / `Flow` for observing state changes
- Use `DatResult<T, E>` for error handling — not exceptions
- Prefer immutable collections
- Use `sealed interface` for state hierarchies
- `DeviceSession.start()` and `stop()` are sync fire-and-forget — observe `session.state` for completion
- `Camera` and `Stream` are `Closeable`; `close()` delegates to `stop()`

## Error Handling

The SDK uses `DatResult<T, E>` for type-safe error handling:

```kotlin
val result = Wearables.someOperation()
result.fold(
    onSuccess = { value -> /* handle success */ },
    onFailure = { error, _ -> /* handle error */ }
)
```

Do **not** use `getOrThrow()` — always handle both paths. Every error type implements `DatError`,
which exposes `description` and `getLocalizedDescription(context)`.

> **Gotcha:** only the two-parameter `fold(onSuccess, onFailure)` / `onFailure { error, cause -> }`
> forms hand you the typed `DatError`. `getOrElse { }` and the one-parameter `onFailure { }` receive
> a raw `Throwable`, so `error.description` does **not** compile there — despite what several
> upstream doc snippets show.

## Naming Conventions

| Suffix     | Purpose                        | Example               |
| ---------- | ------------------------------ | --------------------- |
| `*Manager` | Long-lived resource management | `RegistrationManager` |
| `*Session` | Short-lived flow component     | `DeviceSession`       |
| `*Result`  | DatResult type aliases         | `RegistrationResult`  |
| `*Error`   | Error sealed interfaces        | `DeviceSessionError`  |

Methods: `get*`, `set*`, `check*`, `request*`, `observe*`

## Imports

```kotlin
import com.meta.wearable.dat.core.Wearables                    // Entry point
import com.meta.wearable.dat.core.session.DeviceSession        // Device session
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.camera.Camera                     // Consolidated camera capability
import com.meta.wearable.dat.camera.Stream
import com.meta.wearable.dat.camera.addCamera                  // Extension on DeviceSession
import com.meta.wearable.dat.camera.removeCamera
import com.meta.wearable.dat.camera.types.*                    // VideoFrame, StreamState, etc.
```

For testing:

```kotlin
import com.meta.wearable.dat.mockdevice.MockDeviceKit
import com.meta.wearable.dat.mockdevice.api.GlassesModel
import com.meta.wearable.dat.mockdevice.api.MockDeviceKitConfig
import com.meta.wearable.dat.mockdevice.api.MockGlasses
import com.meta.wearable.dat.mockdevice.api.camera.CameraFacing
```

## Key Types

- `Wearables` — SDK entry point. Call `Wearables.initialize(context)` at startup (returns a `DatResult`)
- `DeviceSession` — created via `Wearables.createSession(deviceSelector)`
- `Camera` — camera hardware capability, attached via `session.addCamera(config)`
- `Stream` — video streaming child of `Camera`, reached via `camera.stream`
- `DeviceSessionState` — `IDLE`, `STARTING`, `STARTED`, `PAUSED`, `STOPPING`, `STOPPED`
- `DeviceSessionError` — `NO_ELIGIBLE_DEVICE`, `DEVICE_DISCONNECTED`, `SESSION_ENDED_BY_DEVICE`,
  `CAPABILITY_ALREADY_ADDED`, `CAPABILITY_DENIED`, `THERMAL_CRITICAL`, `THERMAL_EMERGENCY`,
  `PEAK_POWER_SHUTDOWN`, `BATTERY_CRITICAL`, `DAT_APP_ON_THE_GLASSES_UPDATE_REQUIRED`,
  `DWA_UNAVAILABLE`, and more
- `StreamError` — `STREAM_ERROR`, `CRITICAL_STREAM_ERROR`, `HINGE_CLOSED`, `PERMISSIONS_DENIED`,
  `THERMAL_HOT`, `BATTERY_LOW`, `PEAK_POWER_LIMIT`, `TIMEOUT`
- `StreamConfiguration` — `videoQuality`, `frameRate`, `compressVideo`
- `VideoFrame` — frame buffer with `isCompressed` and `isCodecConfig` flags
- `AutoDeviceSelector` / `SpecificDeviceSelector` — device targeting
- `RegistrationState` — plain enum: `AVAILABLE`, `REGISTERED`, `REGISTERING`, `UNAVAILABLE`, `UNREGISTERING`
- `Wearables.registrationErrorStream` — `Flow<RegistrationError>`, registration errors out-of-band
- `Wearables.getDeviceState(id)` — `StateFlow<DeviceState>` with `thermalLevel`, no session required
- `Wearables.openFirmwareUpdate(activity)` / `openDATGlassesAppUpdate(activity)` — Meta AI deep links
- `MockDeviceKit` — `MockDeviceKit.getInstance(context)`, `enable(config)`, `pairGlasses(GlassesModel)`
- `GlassesModel` — `RAYBAN_META`, `OAKLEY_META_HSTN`, `OAKLEY_META_VANGUARD`, `RAYBAN_META_OPTICS`, `META_GLASSES`
- `DeviceType` — includes `META_GLASSES` (0.8) and the `isDisplayCapable` property (0.7)

## Removed / renamed since 0.6

- `Session` → `DeviceSession`, `SessionError` → `DeviceSessionError`, `SessionState` → `DeviceSessionState`
- `StreamSession` → `Stream`, `StreamSessionState` → `StreamState`
- `session.addStream(...)` / `removeStream()` → `session.addCamera(...)` / `removeCamera()`
- `MockRaybanMeta` → `MockGlasses`, `pairRaybanMeta()` → `pairGlasses(model)`
- `services.cameraKit` → `services.camera`
- `RegistrationState` sealed class hierarchy → plain enum
- DAM opt-out (`com.meta.wearable.mwdat.DAM_ENABLED`) — DAM is always enabled and the key is ignored

## Dependencies (v0.9)

Dependencies use Maven coordinates via GitHub Packages:

```gradle
implementation "com.meta.wearable:mwdat-core:0.9.0"
implementation "com.meta.wearable:mwdat-camera:0.9.0"
implementation "com.meta.wearable:mwdat-mockdevice:0.9.0"
```

Requires the GitHub Packages Maven repository with `GITHUB_ACTOR`/`GITHUB_TOKEN` credentials
(a classic PAT with `read:packages`).

## Links

- [Android API Reference](https://wearables.developer.meta.com/docs/reference/android/dat/0.9)
- [Developer Documentation](https://wearables.developer.meta.com/docs/develop/)
- [GitHub Repository](https://github.com/facebook/meta-wearables-dat-android)
