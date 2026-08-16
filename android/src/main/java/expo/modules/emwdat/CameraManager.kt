package expo.modules.emwdat

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import androidx.exifinterface.media.ExifInterface
import com.meta.wearable.dat.camera.Camera
import com.meta.wearable.dat.camera.Stream
import com.meta.wearable.dat.camera.addCamera
import com.meta.wearable.dat.camera.removeCamera
import com.meta.wearable.dat.camera.types.CameraState
import com.meta.wearable.dat.camera.types.CaptureError
import com.meta.wearable.dat.camera.types.PhotoData
import com.meta.wearable.dat.camera.types.StreamConfiguration
import com.meta.wearable.dat.camera.types.StreamError
import com.meta.wearable.dat.camera.types.StreamState
import com.meta.wearable.dat.camera.types.VideoFrame
import com.meta.wearable.dat.camera.types.VideoQuality
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File

typealias FrameCallback = (Bitmap) -> Unit

/**
 * Manages the consolidated `Camera` capability attached to a `DeviceSession`.
 *
 * SDK 0.9 removed `DeviceSession.addStream(...)`/`removeStream()`. Streaming is reached through
 * `DeviceSession.addCamera(...)`, which returns a [Camera] owning the hardware resource and
 * exposing [Camera.stream]. Stopping the camera cascades to its stream.
 */
object CameraManager {
    private val logger = EMWDATLogger

    // Active cameras/streams keyed by sessionId
    private val cameras: MutableMap<String, Camera> = mutableMapOf()
    private val streams: MutableMap<String, Stream> = mutableMapOf()
    private val videoJobs: MutableMap<String, Job> = mutableMapOf()
    private val stateJobs: MutableMap<String, Job> = mutableMapOf()
    private val errorJobs: MutableMap<String, Job> = mutableMapOf()
    private val cameraStateJobs: MutableMap<String, Job> = mutableMapOf()

    private var scope: CoroutineScope? = null

    // Callbacks
    private var eventEmitter: EventEmitter? = null
    private var frameCallback: FrameCallback? = null
    private var frameCallbackOwner: Any? = null

    fun setEventEmitter(emitter: EventEmitter) {
        this.eventEmitter = emitter
    }

    fun setScope(scope: CoroutineScope) {
        this.scope = scope
    }

    fun setFrameCallback(callback: FrameCallback, owner: Any) {
        this.frameCallback = callback
        this.frameCallbackOwner = owner
    }

    fun removeFrameCallback(owner: Any) {
        if (frameCallbackOwner !== owner) return
        this.frameCallback = null
        this.frameCallbackOwner = null
    }

    // MARK: - Camera Capability Control

    fun addCameraToSession(sessionId: String, config: Map<String, Any>) {
        val session = WearablesManager.getSession(sessionId)
            ?: throw IllegalArgumentException("Session not found: $sessionId")

        if (cameras.containsKey(sessionId)) {
            throw IllegalStateException("A camera is already attached to session: $sessionId")
        }

        val videoQuality = when (config["resolution"] as? String) {
            "high" -> VideoQuality.HIGH
            "medium" -> VideoQuality.MEDIUM
            else -> VideoQuality.LOW
        }
        val frameRate = (config["frameRate"] as? Number)?.toInt() ?: 15
        // iOS expresses the same choice as videoCodec "hvc1".
        val compressVideo = (config["compressVideo"] as? Boolean)
            ?: (config["videoCodec"] as? String == "hvc1")

        val streamConfig = StreamConfiguration(videoQuality, frameRate, compressVideo)

        logger.info("Camera", "Adding camera to session", mapOf(
            "sessionId" to sessionId,
            "quality" to videoQuality.toString(),
            "frameRate" to frameRate,
            "compressVideo" to compressVideo
        ))

        // fold/onFailure expose the typed DeviceSessionError; getOrElse only yields a Throwable.
        val camera: Camera = session.addCamera(streamConfig).fold(
            onSuccess = { it },
            onFailure = { error, _ ->
                throw IllegalStateException("Failed to add camera: ${error.description}")
            }
        )
        val stream = camera.stream
        cameras[sessionId] = camera
        streams[sessionId] = stream

        val currentScope = scope ?: run {
            camera.stop()
            cameras.remove(sessionId)
            streams.remove(sessionId)
            throw IllegalStateException("Module scope not available")
        }

        // Subscribe before start() so no initial transitions are missed.
        cameraStateJobs[sessionId] = currentScope.launch {
            camera.state.collect { state ->
                handleCameraStateChange(sessionId, state)
            }
        }

        videoJobs[sessionId] = currentScope.launch {
            stream.videoStream.collect { frame ->
                handleVideoFrame(sessionId, frame)
            }
        }

        stateJobs[sessionId] = currentScope.launch {
            // `state` replays its current value (STOPPED) on subscribe and we subscribe before
            // start(), so only treat a terminal state as teardown once the stream has been active.
            var hasBeenActive = false
            stream.state.collect { state ->
                handleStateChange(sessionId, state)
                val isTerminal = state == StreamState.STOPPED || state == StreamState.CLOSED
                if (!isTerminal) {
                    hasBeenActive = true
                } else if (hasBeenActive) {
                    hasBeenActive = false
                    // Tears down this very job. Everything it does is synchronous, so it runs to
                    // completion; the collector then observes the cancellation and unwinds.
                    onStreamTerminated(sessionId)
                }
            }
        }

        errorJobs[sessionId] = currentScope.launch {
            stream.errorStream.collect { error ->
                handleStreamError(sessionId, error)
            }
        }

        // Explicit start is required since SDK 0.7 — addCamera only registers the capability.
        stream.start().onFailure { error, _ ->
            logger.error("Camera", "Failed to start stream", mapOf("error" to error.description))
            // A failed start leaves the capability attached — detach it so the next
            // addCamera() doesn't fail with CAPABILITY_ALREADY_ADDED.
            destroyCamera(sessionId, stopCamera = true)
            throw IllegalStateException("Failed to start stream: ${error.description}")
        }

        emitEvent("onCapabilityStateChange", mapOf(
            "sessionId" to sessionId,
            "state" to "active"
        ))

        logger.info("Camera", "Camera added and stream started", mapOf("sessionId" to sessionId))
    }

    fun removeCameraFromSession(sessionId: String) {
        // removeCamera() stops the camera (and its stream child) and detaches it from the session,
        // so a later addCamera() can register a new one.
        WearablesManager.getSession(sessionId)?.removeCamera()?.onFailure { error, _ ->
            logger.warn("Camera", "removeCamera reported an error", mapOf(
                "sessionId" to sessionId,
                "error" to error.description
            ))
        }
        destroyCamera(sessionId, stopCamera = true)

        emitEvent("onCapabilityStateChange", mapOf(
            "sessionId" to sessionId,
            "state" to "stopped"
        ))

        logger.info("Camera", "Camera removed from session", mapOf("sessionId" to sessionId))
    }

    /** Called when the owning session reaches a terminal state — capabilities are cascade-stopped. */
    fun onSessionStopped(sessionId: String) {
        if (!cameras.containsKey(sessionId)) return
        destroyCamera(sessionId, stopCamera = false)
        emitEvent("onCapabilityStateChange", mapOf(
            "sessionId" to sessionId,
            "state" to "stopped"
        ))
    }

    /**
     * The stream reached a terminal state on its own (device error, disconnect, cap-touch
     * tap-and-hold) while the session may still be connected. STOPPED is restartable, so only
     * stopping the camera detaches the capability — without it the next `addCamera()` fails with
     * `CAPABILITY_ALREADY_ADDED`.
     */
    private fun onStreamTerminated(sessionId: String) {
        if (!cameras.containsKey(sessionId)) return
        destroyCamera(sessionId, stopCamera = true)
        emitEvent("onCapabilityStateChange", mapOf(
            "sessionId" to sessionId,
            "state" to "stopped"
        ))
    }

    suspend fun capturePhoto(context: Context, format: String) {
        val stream = streams.values.firstOrNull()
            ?: throw IllegalStateException("No active camera stream")

        logger.info("Camera", "Capturing photo", mapOf("requestedFormat" to format))
        stream.capturePhoto().fold(
            onSuccess = { photoData ->
                handlePhotoCapture(context, photoData, format)
            },
            onFailure = { error, _ ->
                logger.error("Camera", "Photo capture failed", mapOf("error" to error.description))
                throw IllegalStateException("Photo capture failed: ${mapCaptureError(error)}")
            }
        )
    }

    // MARK: - Frame Handling

    private fun handleVideoFrame(sessionId: String, videoFrame: VideoFrame) {
        // Compressed HEVC frames are handed through as metadata only — the JS-facing preview
        // renders decoded bitmaps, and codec-config frames carry no displayable content.
        if (videoFrame.isCompressed) {
            emitEvent("onVideoFrame", mapOf(
                "timestamp" to System.currentTimeMillis(),
                "width" to videoFrame.width,
                "height" to videoFrame.height,
                "isCompressed" to true,
                // isCodecConfig was added to VideoFrame in SDK 0.7 (VPS/SPS/PPS parameter sets).
                "isCodecConfig" to videoFrame.isCodecConfig
            ))
            return
        }

        val buffer = videoFrame.buffer
        val dataSize = buffer.remaining()
        val byteArray = ByteArray(dataSize)

        val originalPosition = buffer.position()
        buffer.get(byteArray)
        buffer.position(originalPosition)

        // I420 -> NV21 -> JPEG -> Bitmap
        val nv21 = convertI420toNV21(byteArray, videoFrame.width, videoFrame.height)
        val image = YuvImage(nv21, ImageFormat.NV21, videoFrame.width, videoFrame.height, null)
        val out = ByteArrayOutputStream()
        image.compressToJpeg(Rect(0, 0, videoFrame.width, videoFrame.height), 50, out)
        val jpegBytes = out.toByteArray()
        val bitmap = BitmapFactory.decodeByteArray(jpegBytes, 0, jpegBytes.size) ?: return

        // Forward to native view
        frameCallback?.invoke(bitmap)

        // Emit metadata to JS
        emitEvent("onVideoFrame", mapOf(
            "timestamp" to System.currentTimeMillis(),
            "width" to videoFrame.width,
            "height" to videoFrame.height,
            "isCompressed" to false,
            "isCodecConfig" to false
        ))
    }

    private fun convertI420toNV21(input: ByteArray, width: Int, height: Int): ByteArray {
        val output = ByteArray(input.size)
        val size = width * height
        val quarter = size / 4

        // Copy Y plane directly
        input.copyInto(output, 0, 0, size)

        // Interleave V and U planes into NV21 format
        for (n in 0 until quarter) {
            output[size + n * 2] = input[size + quarter + n]     // V
            output[size + n * 2 + 1] = input[size + n]           // U
        }
        return output
    }

    // MARK: - State Handling

    private fun handleStateChange(sessionId: String, state: StreamState) {
        val mapped = mapStreamState(state)
        logger.info("Camera", "Stream state changed", mapOf(
            "sessionId" to sessionId,
            "state" to mapped
        ))

        emitEvent("onStreamStateChange", mapOf(
            "sessionId" to sessionId,
            "state" to mapped
        ))
    }

    private fun handleCameraStateChange(sessionId: String, state: CameraState) {
        val mapped = mapCameraState(state)
        logger.info("Camera", "Camera state changed", mapOf(
            "sessionId" to sessionId,
            "state" to mapped
        ))

        emitEvent("onCameraStateChange", mapOf(
            "sessionId" to sessionId,
            "state" to mapped
        ))
    }

    private fun handleStreamError(sessionId: String, error: StreamError) {
        val mapped = mapStreamError(error)
        logger.error("Camera", "Stream error", mapOf(
            "sessionId" to sessionId,
            "error" to mapped
        ))

        emitEvent("onStreamError", mapOf(
            "sessionId" to sessionId,
            "type" to mapped,
            "message" to error.description
        ))
    }

    // MARK: - Photo Handling

    private fun handlePhotoCapture(context: Context, photoData: PhotoData, requestedFormat: String) {
        val timestamp = System.currentTimeMillis()
        val tempDir = context.cacheDir

        when (photoData) {
            is PhotoData.Bitmap -> {
                val filename = "emwdat_photo_${timestamp}.jpg"
                val file = File(tempDir, filename)
                file.outputStream().use { out ->
                    photoData.bitmap.compress(Bitmap.CompressFormat.JPEG, 95, out)
                }
                logger.info("Camera", "Photo saved (Bitmap→JPEG)", mapOf("path" to file.absolutePath))

                emitEvent("onPhotoCaptured", mapOf(
                    "filePath" to file.absolutePath,
                    "format" to "jpeg",
                    "timestamp" to timestamp,
                    "width" to photoData.bitmap.width,
                    "height" to photoData.bitmap.height
                ))
            }
            is PhotoData.HEIC -> {
                val buffer = photoData.data
                val bytes = ByteArray(buffer.remaining())
                val originalPos = buffer.position()
                buffer.get(bytes)
                buffer.position(originalPos)

                // If JPEG requested, decode HEIC to bitmap and re-encode as JPEG
                if (requestedFormat == "jpeg") {
                    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bitmap != null) {
                        val filename = "emwdat_photo_${timestamp}.jpg"
                        val file = File(tempDir, filename)
                        file.outputStream().use { out ->
                            bitmap.compress(Bitmap.CompressFormat.JPEG, 95, out)
                        }
                        logger.info("Camera", "Photo saved (HEIC→JPEG)", mapOf("path" to file.absolutePath))

                        emitEvent("onPhotoCaptured", mapOf(
                            "filePath" to file.absolutePath,
                            "format" to "jpeg",
                            "timestamp" to timestamp,
                            "width" to bitmap.width,
                            "height" to bitmap.height
                        ))
                        return
                    }
                    logger.warn("Camera", "HEIC→JPEG conversion failed, saving as HEIC")
                }

                // Save as HEIC (default or conversion failed)
                val filename = "emwdat_photo_${timestamp}.heic"
                val file = File(tempDir, filename)
                file.writeBytes(bytes)
                logger.info("Camera", "Photo saved (HEIC)", mapOf("path" to file.absolutePath))

                // Try to get dimensions from EXIF
                var width = 0
                var height = 0
                try {
                    val exif = ExifInterface(ByteArrayInputStream(bytes))
                    width = exif.getAttributeInt(ExifInterface.TAG_IMAGE_WIDTH, 0)
                    height = exif.getAttributeInt(ExifInterface.TAG_IMAGE_LENGTH, 0)
                } catch (e: Exception) {
                    logger.warn("Camera", "Could not read HEIC EXIF", mapOf("error" to e.toString()))
                }

                val payload = mutableMapOf<String, Any>(
                    "filePath" to file.absolutePath,
                    "format" to "heic",
                    "timestamp" to timestamp
                )
                if (width > 0 && height > 0) {
                    payload["width"] = width
                    payload["height"] = height
                }
                emitEvent("onPhotoCaptured", payload)
            }
            else -> {
                logger.warn("Camera", "Unknown PhotoData type")
            }
        }
    }

    // MARK: - Mapping Helpers

    /** SDK 0.7 renamed `StreamSessionState` to `StreamState`; 0.8 added `PAUSED`. */
    private fun mapStreamState(state: StreamState): String = when (state) {
        StreamState.STOPPED -> "stopped"
        StreamState.STARTING -> "starting"
        StreamState.STARTED -> "started"
        StreamState.STREAMING -> "streaming"
        StreamState.PAUSED -> "paused"
        StreamState.STOPPING -> "stopping"
        StreamState.CLOSED -> "closed"
    }

    /** `CameraState` was introduced with the consolidated camera capability in SDK 0.9. */
    private fun mapCameraState(state: CameraState): String = when (state) {
        CameraState.STARTING -> "starting"
        CameraState.STARTED -> "started"
        CameraState.STOPPING -> "stopping"
        CameraState.STOPPED -> "stopped"
    }

    /**
     * `StreamError` case names are normalized to the shared JS union. SDK 0.9 removed
     * `THERMAL_EMERGENCY` from this enum (thermal emergencies now surface as session errors).
     */
    private fun mapStreamError(error: StreamError): String = when (error) {
        StreamError.STREAM_ERROR -> "streamError"
        StreamError.CRITICAL_STREAM_ERROR -> "criticalStreamError"
        StreamError.HINGE_CLOSED -> "hingesClosed"
        StreamError.PERMISSIONS_DENIED -> "permissionDenied"
        StreamError.THERMAL_HOT -> "thermalHot"
        StreamError.BATTERY_LOW -> "batteryLow"
        StreamError.PEAK_POWER_LIMIT -> "peakPowerLimit"
        StreamError.TIMEOUT -> "timeout"
    }

    private fun mapCaptureError(error: CaptureError): String = when (error) {
        is CaptureError.DeviceDisconnected -> "deviceDisconnected"
        is CaptureError.NotStreaming -> "notStreaming"
        is CaptureError.CaptureInProgress -> "captureInProgress"
        is CaptureError.CaptureFailed -> "captureFailed"
        else -> "captureFailed"
    }

    // MARK: - Cleanup

    private fun destroyCamera(sessionId: String, stopCamera: Boolean) {
        videoJobs.remove(sessionId)?.cancel()
        stateJobs.remove(sessionId)?.cancel()
        errorJobs.remove(sessionId)?.cancel()
        cameraStateJobs.remove(sessionId)?.cancel()
        val camera = cameras.remove(sessionId)
        streams.remove(sessionId)
        if (stopCamera) {
            // Idempotent — stopping an already-stopped camera is a no-op.
            camera?.stop()
        }
        logger.debug("Camera", "Camera destroyed", mapOf("sessionId" to sessionId))
    }

    fun destroy() {
        for (sessionId in cameras.keys.toList()) {
            destroyCamera(sessionId, stopCamera = true)
        }
    }

    // MARK: - Event Emission

    private fun emitEvent(name: String, body: Map<String, Any>) {
        eventEmitter?.invoke(name, body)
    }
}
