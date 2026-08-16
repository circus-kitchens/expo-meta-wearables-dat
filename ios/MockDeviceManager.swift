#if DEBUG
import Foundation
import MWDATCore
import MWDATMockDevice

/// Manages mock devices for testing without physical hardware.
/// Only available in DEBUG builds.
@MainActor
public final class MockDeviceManager {
    public static let shared = MockDeviceManager()

    private let logger = EMWDATLogger.shared

    /// Map of deviceIdentifier → MockGlasses instance.
    /// SDK 0.8 renamed `MockDisplaylessGlasses`/`MockRaybanMeta` to `MockGlasses`.
    private var devices: [String: any MockGlasses] = [:]

    private init() {}

    // MARK: - Kit Lifecycle

    public func enableMockDeviceKit(initiallyRegistered: Bool = true, initialPermissionsGranted: Bool = true) {
        let config = MockDeviceKitConfig(
            initiallyRegistered: initiallyRegistered,
            initialPermissionsGranted: initialPermissionsGranted
        )
        MockDeviceKit.shared.enable(config: config)
        logger.info("MockDeviceManager", "MockDeviceKit enabled", context: [
            "initiallyRegistered": initiallyRegistered,
            "initialPermissionsGranted": initialPermissionsGranted
        ])
    }

    public func disableMockDeviceKit() {
        MockDeviceKit.shared.disable()
        devices.removeAll()
        logger.info("MockDeviceManager", "MockDeviceKit disabled")
    }

    public func isMockDeviceKitEnabled() -> Bool {
        return MockDeviceKit.shared.isEnabled
    }

    // MARK: - Pair / Unpair

    /// Pair a simulated pair of glasses.
    ///
    /// SDK 0.8 replaced `pairRaybanMeta()` with `pairGlasses(model:)`, which supports every
    /// glasses model and throws `MockDeviceKitError` instead of returning an optional.
    public func pairMockDevice(model: String? = nil) throws -> String {
        let glassesModel = Self.mapGlassesModel(model)
        let device: any MockGlasses
        do {
            device = try MockDeviceKit.shared.pairGlasses(model: glassesModel)
        } catch {
            // `MockDeviceKitError` conforms to `DatError: LocalizedError`, so `localizedDescription`
            // surfaces the SDK's own message.
            throw MockDeviceManagerError.pairingFailed(error.localizedDescription)
        }
        let id = "\(device.deviceIdentifier)"
        devices[id] = device
        logger.info("MockDeviceManager", "Paired mock device", context: [
            "id": id,
            "model": glassesModel.rawValue
        ])
        return id
    }

    public func unpairMockDevice(id: String) throws {
        guard let device = devices[id] else {
            throw MockDeviceManagerError.deviceNotFound(id)
        }
        MockDeviceKit.shared.unpairDevice(device)
        devices.removeValue(forKey: id)
        logger.info("MockDeviceManager", "Unpaired mock device", context: ["id": id])
    }

    public func getMockDevices() -> [String] {
        return Array(devices.keys)
    }

    // MARK: - Power

    public func powerOn(id: String) throws {
        try getDevice(id).powerOn()
    }

    public func powerOff(id: String) throws {
        try getDevice(id).powerOff()
    }

    // MARK: - Don / Doff

    public func don(id: String) throws {
        try getDevice(id).don()
    }

    public func doff(id: String) throws {
        try getDevice(id).doff()
    }

    // MARK: - Fold / Unfold

    public func fold(id: String) throws {
        try getDevice(id).fold()
    }

    public func unfold(id: String) throws {
        try getDevice(id).unfold()
    }

    // MARK: - Captouch (SDK 0.7+)

    /// Simulate a single cap-touch tap, which pauses or resumes the active stream.
    public func tap(id: String) throws {
        try getDevice(id).services.captouch.tap()
    }

    /// Simulate a cap-touch tap-and-hold, which stops the active stream.
    public func tapAndHold(id: String) throws {
        try getDevice(id).services.captouch.tapAndHold()
    }

    // MARK: - Camera (file-based)

    public func setCameraFeed(id: String, fileURL: URL) throws {
        let camera = try getDevice(id).services.camera
        camera.setCameraFeed(fileURL: fileURL)
    }

    public func setCapturedImage(id: String, fileURL: URL) throws {
        let camera = try getDevice(id).services.camera
        camera.setCapturedImage(fileURL: fileURL)
    }

    // MARK: - Camera (phone camera)

    /// `setCameraFeed(cameraFacing:)` became synchronous in SDK 0.9.
    public func setCameraFeedFromCamera(id: String, facing: String) throws {
        let camera = try getDevice(id).services.camera
        let cameraFacing: CameraFacing = facing == "back" ? .back : .front
        camera.setCameraFeed(cameraFacing: cameraFacing)
    }

    // MARK: - Permissions

    public func setPermissionStatus(permission: String, status: String) {
        guard let perm = mapPermission(permission),
              let stat = mapPermissionStatus(status) else { return }
        MockDeviceKit.shared.permissions.set(perm, stat)
        logger.info("MockDeviceManager", "Set permission status", context: [
            "permission": permission,
            "status": status
        ])
    }

    public func setPermissionRequestResult(permission: String, result: String) {
        guard let perm = mapPermission(permission),
              let stat = mapPermissionStatus(result) else { return }
        MockDeviceKit.shared.permissions.setRequestResult(perm, result: stat)
        logger.info("MockDeviceManager", "Set permission request result", context: [
            "permission": permission,
            "result": result
        ])
    }

    // MARK: - Helpers

    private func getDevice(_ id: String) throws -> any MockGlasses {
        guard let device = devices[id] else {
            throw MockDeviceManagerError.deviceNotFound(id)
        }
        return device
    }

    /// Maps the JS `GlassesModel` string onto the SDK enum, defaulting to Ray-Ban Meta.
    nonisolated static func mapGlassesModel(_ model: String?) -> GlassesModel {
        switch model {
        case "oakleyMetaHSTN": return .oakleyMetaHSTN
        case "oakleyMetaVanguard": return .oakleyMetaVanguard
        case "rayBanMetaOptics": return .rayBanMetaOptics
        case "metaGlasses": return .metaGlasses
        default: return .rayBanMeta
        }
    }

    private func mapPermission(_ permission: String) -> Permission? {
        switch permission {
        case "camera": return .camera
        default: return nil
        }
    }

    private func mapPermissionStatus(_ status: String) -> PermissionStatus? {
        switch status {
        case "granted": return .granted
        case "denied": return .denied
        default: return nil
        }
    }
}

public enum MockDeviceManagerError: LocalizedError {
    case deviceNotFound(String)
    case pairingFailed(String)

    public var errorDescription: String? {
        switch self {
        case .deviceNotFound(let id):
            return "Mock device not found: \(id)"
        case .pairingFailed(let reason):
            return "Could not pair mock glasses: \(reason)"
        }
    }
}
#endif
