import Foundation
import MWDATCore

/// Callback type for sending events to the Expo module
public typealias EventEmitter = (String, [String: Any]) -> Void

/// Singleton manager for Meta Wearables SDK
/// Handles state management, event subscription, and coordinates with the Expo module
@MainActor
public final class WearablesManager {
    public static let shared = WearablesManager()

    private let logger = EMWDATLogger.shared

    // MARK: - State

    private(set) var isConfigured = false
    private var eventEmitter: EventEmitter?

    // MARK: - Listener Tokens

    private var registrationStateToken: AnyListenerToken?
    private var devicesToken: AnyListenerToken?
    private var deviceLinkStateTokens: [DeviceIdentifier: AnyListenerToken] = [:]
    private var deviceCompatibilityTokens: [DeviceIdentifier: AnyListenerToken] = [:]
    /// Per-device health observation (`thermalLevel`). Replaces the
    /// `addDeviceSessionStateListener(forDeviceId:)` API removed in SDK 0.7.
    private var deviceStateTasks: [DeviceIdentifier: Task<Void, Never>] = [:]
    private var urlCallbackObserver: NSObjectProtocol?

    // MARK: - Device Sessions

    /// Active device sessions keyed by sessionId (UUID string)
    private var sessions: [String: DeviceSession] = [:]
    private var sessionStateTokens: [String: AnyListenerToken] = [:]
    private var sessionErrorTokens: [String: AnyListenerToken] = [:]

    // MARK: - Cached State

    private(set) var currentRegistrationState: RegistrationState = .unavailable
    private(set) var currentDevices: [DeviceIdentifier] = []

    private init() {}

    // MARK: - Configuration

    /// Set the event emitter callback for sending events to JavaScript
    public func setEventEmitter(_ emitter: @escaping EventEmitter) {
        logger.debug("Manager", "Event emitter set")
        self.eventEmitter = emitter
    }

    /// Configure the Wearables SDK (idempotent - safe to call multiple times)
    public func configure() throws {
        guard !isConfigured else {
            logger.info("Manager", "SDK already configured, skipping")
            return
        }

        logger.info("Manager", "Configuring SDK")
        try Wearables.configure()
        isConfigured = true

        setupListeners()
        setupURLCallbackHandler()

        logger.info("Manager", "SDK configured and listeners attached")
    }

    // MARK: - Listeners Setup

    private func setupListeners() {
        registrationStateToken = Wearables.shared.addRegistrationStateListener { [weak self] state in
            Task { @MainActor in
                self?.handleRegistrationStateChange(state)
            }
        }

        devicesToken = Wearables.shared.addDevicesListener { [weak self] devices in
            Task { @MainActor in
                self?.handleDevicesChange(devices)
            }
        }

        logger.debug("Manager", "Listeners attached")
    }

    // MARK: - URL Callback Handler (backup for AppDelegateSubscriber)

    private func setupURLCallbackHandler() {
        urlCallbackObserver = NotificationCenter.default.addObserver(
            forName: Notification.Name("EMWDATURLCallback"),
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let url = notification.userInfo?["url"] as? URL else {
                Task { @MainActor in
                    self?.logger.warn("Manager", "URL callback received but URL is missing")
                }
                return
            }
            Task { @MainActor in
                await self?.handleUrl(url)
            }
        }
        logger.debug("Manager", "URL callback handler registered")
    }

    // MARK: - URL Handling

    /// Handle a URL callback from the Meta AI app
    @discardableResult
    public func handleUrl(_ url: URL) async -> Bool {
        logger.info("Manager", "Handling URL callback", context: ["url": url.absoluteString])
        do {
            let handled = try await Wearables.shared.handleUrl(url)
            logger.info("Manager", "URL callback result", context: ["handled": handled])
            return handled
        } catch {
            logger.error("Manager", "handleUrl failed", error: error)
            return false
        }
    }

    // MARK: - State Change Handlers

    private func handleRegistrationStateChange(_ state: RegistrationState) {
        logger.info("Manager", "Registration state changed", context: [
            "from": String(describing: currentRegistrationState),
            "to": String(describing: state)
        ])

        currentRegistrationState = state
        emitEvent("onRegistrationStateChange", [
            "state": mapRegistrationState(state)
        ])
    }

    private func handleDevicesChange(_ devices: [DeviceIdentifier]) {
        logger.info("Manager", "Devices changed", context: ["count": devices.count])

        let previousDevices = Set(currentDevices)
        let newDevices = Set(devices)
        let addedDevices = newDevices.subtracting(previousDevices)
        let removedDevices = previousDevices.subtracting(newDevices)

        // Remove listeners for removed devices
        for deviceId in removedDevices {
            deviceLinkStateTokens[deviceId] = nil
            deviceCompatibilityTokens[deviceId] = nil
            deviceStateTasks[deviceId]?.cancel()
            deviceStateTasks[deviceId] = nil
            logger.debug("Manager", "Removed device listeners", context: ["deviceId": deviceId])
        }

        // Add listeners for new devices
        for deviceId in addedDevices {
            if let device = Wearables.shared.deviceForIdentifier(deviceId) {
                // Link state listener
                let linkToken = device.addLinkStateListener { [weak self] linkState in
                    Task { @MainActor in
                        self?.handleDeviceLinkStateChange(deviceId: deviceId, linkState: linkState)
                    }
                }
                deviceLinkStateTokens[deviceId] = linkToken

                // Compatibility listener
                let compatToken = device.addCompatibilityListener { [weak self] compatibility in
                    Task { @MainActor in
                        self?.handleDeviceCompatibilityChange(deviceId: deviceId, compatibility: compatibility)
                    }
                }
                deviceCompatibilityTokens[deviceId] = compatToken

                // Device health (thermal) stream — always-on, no session required.
                // Added in SDK 0.7 alongside the removal of the per-device session-state listener.
                deviceStateTasks[deviceId] = Task { @MainActor [weak self] in
                    for await state in Wearables.shared.deviceStateStream(for: deviceId) {
                        guard !Task.isCancelled else { return }
                        self?.handleDeviceStateChange(deviceId: deviceId, deviceState: state)
                    }
                }

                logger.debug("Manager", "Added device listeners", context: ["deviceId": deviceId])
            }
        }

        currentDevices = devices
        emitDeviceList()
    }

    private func handleDeviceLinkStateChange(deviceId: DeviceIdentifier, linkState: LinkState) {
        logger.info("Manager", "Device link state changed", context: [
            "deviceId": deviceId,
            "linkState": String(describing: linkState)
        ])

        emitEvent("onLinkStateChange", [
            "deviceId": deviceId,
            "linkState": mapLinkState(linkState)
        ])

        // Re-emit full device list so JS side gets updated device data
        emitDeviceList()

        // Delayed re-emit: properties like compatibility may update after connection is established
        if linkState == .connected {
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 1_500_000_000)
                self?.emitDeviceList()
            }
        }
    }

    private func handleDeviceCompatibilityChange(deviceId: DeviceIdentifier, compatibility: Compatibility) {
        logger.info("Manager", "Device compatibility changed", context: [
            "deviceId": deviceId,
            "compatibility": String(describing: compatibility)
        ])

        emitEvent("onCompatibilityChange", [
            "deviceId": deviceId,
            "compatibility": mapCompatibility(compatibility)
        ])

        // Re-emit full device list so JS side gets updated device data
        emitDeviceList()
    }

    private func handleDeviceStateChange(deviceId: DeviceIdentifier, deviceState: DeviceState) {
        logger.debug("Manager", "Device state changed", context: [
            "deviceId": deviceId,
            "thermalLevel": String(describing: deviceState.thermalLevel)
        ])

        emitEvent("onDeviceStateChange", [
            "deviceId": deviceId,
            "thermalLevel": mapThermalLevel(deviceState.thermalLevel)
        ])
    }

    private func emitDeviceList() {
        emitEvent("onDevicesChange", [
            "devices": currentDevices.compactMap { id -> [String: Any]? in
                guard let device = Wearables.shared.deviceForIdentifier(id) else { return nil }
                return serializeDevice(device)
            }
        ])
    }

    // MARK: - Session Management

    /// Create a new device session. Returns a unique sessionId.
    public func createSession(deviceId: String? = nil) throws -> String {
        guard isConfigured else {
            throw WearablesManagerError.notConfigured
        }

        let deviceSelector: any DeviceSelector
        if let deviceId = deviceId {
            deviceSelector = SpecificDeviceSelector(device: deviceId)
            logger.info("Manager", "Creating session for device", context: ["deviceId": deviceId])
        } else {
            deviceSelector = AutoDeviceSelector(wearables: Wearables.shared)
            logger.info("Manager", "Creating session with auto device selector")
        }

        let session = try Wearables.shared.createSession(deviceSelector: deviceSelector)
        let sessionId = UUID().uuidString
        sessions[sessionId] = session

        // Listen to session state
        let stateToken = session.statePublisher.listen { [weak self] state in
            Task { @MainActor in
                self?.handleSessionStateChange(sessionId: sessionId, state: state)
            }
        }
        sessionStateTokens[sessionId] = stateToken

        // Listen to session errors
        let errorToken = session.errorPublisher.listen { [weak self] error in
            Task { @MainActor in
                self?.handleSessionError(sessionId: sessionId, error: error)
            }
        }
        sessionErrorTokens[sessionId] = errorToken

        logger.info("Manager", "Session created", context: ["sessionId": sessionId])
        return sessionId
    }

    /// Start a previously created session.
    public func startSession(sessionId: String) throws {
        guard let session = sessions[sessionId] else {
            throw WearablesManagerError.sessionNotFound(sessionId)
        }
        logger.info("Manager", "Starting session", context: ["sessionId": sessionId])
        try session.start()
    }

    /// Stop a session. This is terminal — create a new session to stream again.
    public func stopSession(sessionId: String) throws {
        guard let session = sessions[sessionId] else {
            throw WearablesManagerError.sessionNotFound(sessionId)
        }
        logger.info("Manager", "Stopping session", context: ["sessionId": sessionId])
        session.stop()
    }

    /// Get the DeviceSession for a given sessionId (used by CameraManager).
    public func getSession(sessionId: String) -> DeviceSession? {
        return sessions[sessionId]
    }

    /// Clean up a stopped session.
    public func removeSession(sessionId: String) {
        sessionStateTokens[sessionId] = nil
        sessionErrorTokens[sessionId] = nil
        sessions[sessionId] = nil
        logger.info("Manager", "Session removed", context: ["sessionId": sessionId])
    }

    private func handleSessionStateChange(sessionId: String, state: DeviceSessionState) {
        logger.info("Manager", "Session state changed", context: [
            "sessionId": sessionId,
            "state": String(describing: state)
        ])

        emitEvent("onDeviceSessionStateChange", [
            "sessionId": sessionId,
            "state": mapDeviceSessionState(state)
        ])

        // Auto-clean stopped sessions
        if state == .stopped {
            removeSession(sessionId: sessionId)
        }
    }

    private func handleSessionError(sessionId: String, error: DeviceSessionError) {
        logger.error("Manager", "Session error", context: [
            "sessionId": sessionId,
            "error": String(describing: error)
        ])

        emitEvent("onDeviceSessionError", [
            "sessionId": sessionId,
            "error": mapDeviceSessionError(error),
            "message": error.errorDescription ?? ""
        ])
    }

    // MARK: - Registration

    public func startRegistration() async throws {
        guard isConfigured else {
            throw WearablesManagerError.notConfigured
        }

        logger.info("Manager", "Starting registration")
        try await Wearables.shared.startRegistration()
    }

    public func startUnregistration() async throws {
        guard isConfigured else {
            throw WearablesManagerError.notConfigured
        }

        logger.info("Manager", "Starting unregistration")
        try await Wearables.shared.startUnregistration()
    }

    // MARK: - Meta AI Navigation (SDK 0.7+)

    /// Open the Meta AI firmware-update screen for the connected device.
    public func openFirmwareUpdate() async throws {
        guard isConfigured else {
            throw WearablesManagerError.notConfigured
        }
        logger.info("Manager", "Opening firmware update")
        do {
            try await Wearables.shared.openFirmwareUpdate()
        } catch {
            throw WearablesManagerError.navigationFailed(mapNavigationError(error))
        }
    }

    /// Open the Meta AI DAT-glasses-app update destination for this app.
    public func openDATGlassesAppUpdate() async throws {
        guard isConfigured else {
            throw WearablesManagerError.notConfigured
        }
        logger.info("Manager", "Opening DAT glasses app update")
        do {
            try await Wearables.shared.openDATGlassesAppUpdate()
        } catch {
            throw WearablesManagerError.navigationFailed(mapNavigationError(error))
        }
    }

    // MARK: - Permissions

    public func checkPermissionStatus(_ permission: Permission) async throws -> PermissionStatus {
        logger.debug("Manager", "Checking permission status", context: ["permission": String(describing: permission)])
        return try await Wearables.shared.checkPermissionStatus(permission)
    }

    public func requestPermission(_ permission: Permission) async throws -> PermissionStatus {
        guard isConfigured else {
            throw WearablesManagerError.notConfigured
        }

        logger.info("Manager", "Requesting permission", context: ["permission": String(describing: permission)])
        let status = try await Wearables.shared.requestPermission(permission)

        emitEvent("onPermissionStatusChange", [
            "permission": permission == .camera ? "camera" : "unknown",
            "status": mapPermissionStatus(status)
        ])

        return status
    }

    // MARK: - Devices

    public func getDevices() -> [[String: Any]] {
        return currentDevices.compactMap { id -> [String: Any]? in
            guard let device = Wearables.shared.deviceForIdentifier(id) else { return nil }
            return serializeDevice(device)
        }
    }

    public func getDevice(identifier: DeviceIdentifier) -> [String: Any]? {
        guard let device = Wearables.shared.deviceForIdentifier(identifier) else { return nil }
        return serializeDevice(device)
    }

    // MARK: - Event Emission

    private func emitEvent(_ name: String, _ body: [String: Any]) {
        logger.debug("Manager", "Emitting event", context: ["event": name])
        eventEmitter?(name, body)
    }

    // MARK: - Serialization

    private func serializeDevice(_ device: Device) -> [String: Any] {
        return [
            "identifier": device.identifier,
            "name": device.name,
            "linkState": mapLinkState(device.linkState),
            "deviceType": mapDeviceType(device.deviceType()),
            "compatibility": mapCompatibility(device.compatibility()),
            // Added in SDK 0.7 / 0.9 — whether the device can render Display content.
            "supportsDisplay": device.supportsDisplay()
        ]
    }

    // MARK: - Mapping Helpers

    /// `RegistrationState` is `@frozen`.
    private func mapRegistrationState(_ state: RegistrationState) -> String {
        switch state {
        case .unavailable: return "unavailable"
        case .available: return "available"
        case .registering: return "registering"
        case .registered: return "registered"
        }
    }

    private func mapPermissionStatus(_ status: PermissionStatus) -> String {
        switch status {
        case .granted: return "granted"
        case .denied: return "denied"
        @unknown default: return "denied"
        }
    }

    /// `LinkState` is `@frozen`.
    private func mapLinkState(_ linkState: LinkState) -> String {
        switch linkState {
        case .connected: return "connected"
        case .connecting: return "connecting"
        case .disconnected: return "disconnected"
        }
    }

    private func mapCompatibility(_ compat: Compatibility) -> String {
        switch compat {
        case .compatible: return "compatible"
        case .undefined: return "undefined"
        case .deviceUpdateRequired: return "deviceUpdateRequired"
        case .sdkUpdateRequired: return "sdkUpdateRequired"
        @unknown default: return "undefined"
        }
    }

    /// `DeviceType` is a resilient (non-frozen) `String` enum.
    private func mapDeviceType(_ deviceType: DeviceType) -> String {
        switch deviceType {
        case .rayBanMeta: return "rayBanMeta"
        case .oakleyMetaHSTN: return "oakleyMetaHSTN"
        case .oakleyMetaVanguard: return "oakleyMetaVanguard"
        case .metaRayBanDisplay: return "metaRayBanDisplay"
        case .rayBanMetaOptics: return "rayBanMetaOptics"
        case .metaGlasses: return "metaGlasses"
        case .unknown: return "unknown"
        @unknown default: return "unknown"
        }
    }

    /// `DeviceSessionState` is `@frozen`.
    private func mapDeviceSessionState(_ state: DeviceSessionState) -> String {
        switch state {
        case .idle: return "idle"
        case .starting: return "starting"
        case .started: return "started"
        case .paused: return "paused"
        case .stopping: return "stopping"
        case .stopped: return "stopped"
        }
    }

    /// `DeviceSessionError` is `@frozen`. Cases added in SDK 0.7–0.9 cover thermal,
    /// battery, peak-power, glasses-app-update and DWA availability conditions.
    private func mapDeviceSessionError(_ error: DeviceSessionError) -> String {
        switch error {
        case .noEligibleDevice: return "noEligibleDevice"
        case .sessionAlreadyStopped: return "sessionAlreadyStopped"
        case .sessionAlreadyExists: return "sessionAlreadyExists"
        case .sessionIdle: return "sessionIdle"
        case .capabilityAlreadyActive: return "capabilityAlreadyActive"
        case .capabilityNotFound: return "capabilityNotFound"
        case .thermalCritical: return "thermalCritical"
        case .thermalEmergency: return "thermalEmergency"
        case .peakPowerShutdown: return "peakPowerShutdown"
        case .batteryCritical: return "batteryCritical"
        case .datAppOnTheGlassesUpdateRequired: return "datAppOnTheGlassesUpdateRequired"
        case .dwaUnavailable: return "dwaUnavailable"
        case .unexpectedError: return "unexpectedError"
        }
    }

    /// `ThermalLevel` is `@frozen`. Added in SDK 0.7.
    private func mapThermalLevel(_ level: ThermalLevel) -> String {
        switch level {
        case .unknown: return "unknown"
        case .none: return "none"
        case .light: return "light"
        case .moderate: return "moderate"
        case .severe: return "severe"
        case .critical: return "critical"
        case .emergency: return "emergency"
        case .shutdown: return "shutdown"
        }
    }

    /// `NavigationError` is `@frozen`. Added in SDK 0.7.
    private func mapNavigationError(_ error: NavigationError) -> String {
        switch error {
        case .metaAINotInstalled: return "metaAINotInstalled"
        case .notRegistered: return "notRegistered"
        }
    }

    // MARK: - Cleanup

    public func cleanup() {
        logger.info("Manager", "Cleaning up listeners")
        registrationStateToken = nil
        devicesToken = nil
        deviceLinkStateTokens.removeAll()
        deviceCompatibilityTokens.removeAll()
        deviceStateTasks.values.forEach { $0.cancel() }
        deviceStateTasks.removeAll()
        sessionStateTokens.removeAll()
        sessionErrorTokens.removeAll()
        sessions.removeAll()

        if let observer = urlCallbackObserver {
            NotificationCenter.default.removeObserver(observer)
            urlCallbackObserver = nil
        }
    }
}

// MARK: - Errors

public enum WearablesManagerError: LocalizedError {
    case alreadyConfigured
    case notConfigured
    case sessionNotFound(String)
    case navigationFailed(String)

    public var errorDescription: String? {
        switch self {
        case .alreadyConfigured:
            return "Wearables SDK has already been configured"
        case .notConfigured:
            return "Wearables SDK has not been configured. Call configure() first."
        case .sessionNotFound(let id):
            return "Session not found: \(id)"
        case .navigationFailed(let reason):
            return "Could not open the Meta AI app: \(reason)"
        }
    }
}
