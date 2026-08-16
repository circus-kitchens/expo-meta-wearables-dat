import {
  type ConfigPlugin,
  withAndroidManifest,
  withGradleProperties,
  withInfoPlist,
  withPodfileProperties,
  withProjectBuildGradle,
  withXcodeProject,
} from "expo/config-plugins";

type EMWDATPluginProps = {
  /** URL scheme for Meta AI app callback (required). Do not include "://". */
  urlScheme: string;
  /** Meta App ID — omit or use "" for Developer Mode (default). Published apps get a dedicated value from the Wearables Developer Center. */
  metaAppId?: string;
  /** Client Token from Wearables Developer Center (optional for Developer Mode). */
  clientToken?: string;
  /** Custom NSBluetoothAlwaysUsageDescription text */
  bluetoothUsageDescription?: string;
  /** Custom NSLocalNetworkUsageDescription text (Wi-Fi transport for camera streaming). */
  localNetworkUsageDescription?: string;
  /** GitHub token for accessing Meta Wearables Maven packages. Falls back to GITHUB_TOKEN env var. */
  githubToken?: string;
  /** Opt out of DAT SDK crash reporting (SDK 0.9+). Default: false. */
  crashReportingOptOut?: boolean;
  /** Opt out of DAT SDK analytics/telemetry. Default: false. */
  analyticsOptOut?: boolean;
};

/** iOS deployment target required by Meta Wearables DAT SDK 0.9 (bumped from 15.2 in 0.9.0). */
const IOS_DEPLOYMENT_TARGET = "17.2";

function addUniqueStringToArray(plist: Record<string, any>, key: string, value: string): void {
  const arr: string[] = plist[key] ?? [];
  if (!arr.includes(value)) {
    arr.push(value);
  }
  plist[key] = arr;
}

const withEMWDAT: ConfigPlugin<EMWDATPluginProps> = (config, props) => {
  let urlScheme = props.urlScheme;

  // Strip "://" suffix if present (common mistake)
  if (urlScheme.includes("://")) {
    console.warn(
      `[EMWDAT] urlScheme "${urlScheme}" contains "://". Stripping protocol suffix — only the scheme name is needed (e.g. "myapp", not "myapp://").`
    );
    urlScheme = urlScheme.replace(/:\/\/.*$/, "");
  }

  const metaAppId = props.metaAppId ?? "";
  const bluetoothDescription =
    props.bluetoothUsageDescription ?? "This app uses Bluetooth to connect to Meta Wearables.";
  const localNetworkDescription =
    props.localNetworkUsageDescription ??
    "This lets your phone find and connect to your glasses over Wi-Fi.";

  // =========================================================================
  // iOS Configuration
  // =========================================================================

  // Set iOS deployment target (required by Meta Wearables DAT SDK)
  config = withPodfileProperties(config, (config) => {
    config.modResults["ios.deploymentTarget"] = IOS_DEPLOYMENT_TARGET;
    return config;
  });

  // Set deployment target + embed MWDAT dynamic frameworks in the Xcode project
  config = withXcodeProject(config, (config) => {
    const project = config.modResults;

    // Set deployment target on all app-level build configurations
    const configurations = project.pbxXCBuildConfigurationSection();
    for (const key in configurations) {
      const buildSettings = configurations[key].buildSettings;
      if (buildSettings?.PRODUCT_BUNDLE_IDENTIFIER) {
        buildSettings.IPHONEOS_DEPLOYMENT_TARGET = IOS_DEPLOYMENT_TARGET;
      }
    }

    // Embed MWDATCamera & MWDATCore dynamic frameworks.
    // The SPM products are linked via spm_dependency in the podspec but CocoaPods
    // doesn't embed them — we add a shell script build phase to copy + sign them.
    const target = project.getFirstTarget().uuid;
    const shellScript = `
FRAMEWORKS=("MWDATCamera" "MWDATCore" "MWDATMockDevice")
for fw in "\${FRAMEWORKS[@]}"; do
  SRC="\${BUILT_PRODUCTS_DIR}/\${fw}.framework"
  DST="\${BUILT_PRODUCTS_DIR}/\${FRAMEWORKS_FOLDER_PATH}/\${fw}.framework"
  if [ -d "\${SRC}" ]; then
    mkdir -p "$(dirname "\${DST}")"
    cp -R "\${SRC}" "\${DST}"
    if [ -n "\${EXPANDED_CODE_SIGN_IDENTITY}" ]; then
      codesign --force --sign "\${EXPANDED_CODE_SIGN_IDENTITY}" --preserve-metadata=identifier,entitlements "\${DST}"
    fi
  fi
done
`.trim();

    project.addBuildPhase([], "PBXShellScriptBuildPhase", "Embed MWDAT Frameworks", target, {
      shellPath: "/bin/sh",
      shellScript,
      inputPaths: [
        '"${BUILT_PRODUCTS_DIR}/MWDATCamera.framework"',
        '"${BUILT_PRODUCTS_DIR}/MWDATCore.framework"',
        '"${BUILT_PRODUCTS_DIR}/MWDATMockDevice.framework"',
      ],
      outputPaths: [
        '"${BUILT_PRODUCTS_DIR}/${FRAMEWORKS_FOLDER_PATH}/MWDATCamera.framework"',
        '"${BUILT_PRODUCTS_DIR}/${FRAMEWORKS_FOLDER_PATH}/MWDATCore.framework"',
        '"${BUILT_PRODUCTS_DIR}/${FRAMEWORKS_FOLDER_PATH}/MWDATMockDevice.framework"',
      ],
    });

    return config;
  });

  config = withInfoPlist(config, (config) => {
    const plist = config.modResults;

    // URL scheme for Meta AI app callback — add to CFBundleURLTypes
    const urlTypes: { CFBundleURLSchemes: string[] }[] = plist.CFBundleURLTypes ?? [];
    const existingSchemes = urlTypes.flatMap((t) => t.CFBundleURLSchemes ?? []);
    if (!existingSchemes.includes(urlScheme)) {
      urlTypes.push({ CFBundleURLSchemes: [urlScheme] });
    }
    plist.CFBundleURLTypes = urlTypes;

    // LSApplicationQueriesSchemes — needed to discover Meta AI app
    addUniqueStringToArray(plist, "LSApplicationQueriesSchemes", "fb-viewapp");

    // UISupportedExternalAccessoryProtocols — wearables communication
    addUniqueStringToArray(plist, "UISupportedExternalAccessoryProtocols", "com.meta.ar.wearable");

    // UIBackgroundModes — Bluetooth LE is the baseline transport for discovery, session
    // setup and control; `bluetooth-central` keeps it alive in the background.
    addUniqueStringToArray(plist, "UIBackgroundModes", "bluetooth-central");
    addUniqueStringToArray(plist, "UIBackgroundModes", "bluetooth-peripheral");
    addUniqueStringToArray(plist, "UIBackgroundModes", "external-accessory");

    // NSBluetoothAlwaysUsageDescription
    plist.NSBluetoothAlwaysUsageDescription = bluetoothDescription;
    plist.NSBluetoothPeripheralUsageDescription = bluetoothDescription;

    // Wi-Fi transport (SDK 0.8+) — high-bandwidth camera streaming discovers the glasses
    // over the local network via Bonjour. Denying it falls back to Bluetooth LE without streaming.
    plist.NSLocalNetworkUsageDescription = localNetworkDescription;
    addUniqueStringToArray(plist, "NSBonjourServices", "_bonjour._tcp");

    // MWDAT configuration dictionary. MetaAppID, ClientToken and TeamID are used for app
    // attestation; in Developer Mode attestation is skipped and the values can stay empty.
    const mwdatConfig: Record<string, string | { OptOut: boolean }> = {
      AppLinkURLScheme: `${urlScheme}://`,
      MetaAppID: metaAppId,
      TeamID: "$(DEVELOPMENT_TEAM)",
    };
    if (props.clientToken) {
      mwdatConfig.ClientToken = props.clientToken;
    }
    if (props.crashReportingOptOut) {
      mwdatConfig.CrashReporting = { OptOut: true };
    }
    if (props.analyticsOptOut) {
      mwdatConfig.Analytics = { OptOut: true };
    }
    plist.MWDAT = mwdatConfig;

    return config;
  });

  // =========================================================================
  // Android Configuration
  // =========================================================================

  // Add GitHub Packages Maven repository for Meta Wearables DAT SDK
  config = withProjectBuildGradle(config, (config) => {
    const githubToken = props.githubToken ?? "";
    const mavenBlock = `
        maven {
            url = uri("https://maven.pkg.github.com/facebook/meta-wearables-dat-android")
            credentials {
                username = System.getenv("GITHUB_ACTOR") ?: ""
                password = System.getenv("GITHUB_TOKEN") ?: "${githubToken}"
            }
        }`;

    const contents = config.modResults.contents;

    // Inject into allprojects.repositories block (standard React Native layout)
    if (contents.includes("allprojects")) {
      config.modResults.contents = contents.replace(
        /(allprojects\s*\{[\s\S]*?repositories\s*\{)/,
        `$1${mavenBlock}`
      );
    }

    return config;
  });

  // Ensure minSdkVersion meets Meta Wearables DAT SDK requirement (31).
  // Only raises — never lowers an already-higher value.
  config = withGradleProperties(config, (config) => {
    const MIN_SDK_REQUIRED = 31;
    const existing = config.modResults.find(
      (p) => p.type === "property" && p.key === "android.minSdkVersion"
    );
    const current = existing ? parseInt((existing as { value: string }).value, 10) : 0;

    if (current < MIN_SDK_REQUIRED) {
      config.modResults = config.modResults.filter(
        (p) => !(p.type === "property" && p.key === "android.minSdkVersion")
      );
      config.modResults.push({
        type: "property",
        key: "android.minSdkVersion",
        value: String(MIN_SDK_REQUIRED),
      });
    }

    return config;
  });

  // Add Bluetooth permissions, meta-data, and deep link intent-filter to AndroidManifest
  config = withAndroidManifest(config, (config) => {
    const manifest = config.modResults;

    // Add Bluetooth permissions required by the Meta Wearables DAT SDK
    const permissions = manifest.manifest["uses-permission"] ?? [];
    const addPermission = (name: string) => {
      if (!permissions.some((p: any) => p.$?.["android:name"] === name)) {
        permissions.push({ $: { "android:name": name } });
      }
    };
    addPermission("android.permission.BLUETOOTH");
    addPermission("android.permission.BLUETOOTH_CONNECT");
    // Registration and attestation talk to Meta's backend.
    addPermission("android.permission.INTERNET");
    manifest.manifest["uses-permission"] = permissions;

    const application = manifest.manifest.application?.[0];
    if (!application) return config;

    // Add APPLICATION_ID meta-data
    const metaData = application["meta-data"] ?? [];
    const appIdKey = "com.meta.wearable.mwdat.APPLICATION_ID";
    if (!metaData.some((m: any) => m.$?.["android:name"] === appIdKey)) {
      metaData.push({
        $: {
          "android:name": appIdKey,
          "android:value": metaAppId || "0",
        },
      });
    }

    // Add CLIENT_TOKEN meta-data if provided
    if (props.clientToken) {
      const clientTokenKey = "com.meta.wearable.mwdat.CLIENT_TOKEN";
      if (!metaData.some((m: any) => m.$?.["android:name"] === clientTokenKey)) {
        metaData.push({
          $: {
            "android:name": clientTokenKey,
            "android:value": props.clientToken,
          },
        });
      }
    }

    // Opt-out switches. DAM_ENABLED is intentionally not emitted — SDK 0.9 always enables
    // the Device Access Toolkit App Model and ignores the key.
    const addMetaDataFlag = (name: string) => {
      if (!metaData.some((m: any) => m.$?.["android:name"] === name)) {
        metaData.push({ $: { "android:name": name, "android:value": "true" } });
      }
    };
    if (props.crashReportingOptOut) {
      addMetaDataFlag("com.meta.wearable.mwdat.CRASH_REPORTING_OPT_OUT");
    }
    if (props.analyticsOptOut) {
      addMetaDataFlag("com.meta.wearable.mwdat.ANALYTICS_OPT_OUT");
    }

    application["meta-data"] = metaData;

    // Add deep link intent-filter to main activity
    const mainActivity = application.activity?.find(
      (a: any) =>
        a.$?.["android:name"] === ".MainActivity" ||
        a.$?.["android:name"]?.endsWith(".MainActivity")
    );

    if (mainActivity) {
      const intentFilters = mainActivity["intent-filter"] ?? [];
      const hasScheme = intentFilters.some((f: any) =>
        f.data?.some((d: any) => d.$?.["android:scheme"] === urlScheme)
      );

      if (!hasScheme) {
        intentFilters.push({
          action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
          category: [
            { $: { "android:name": "android.intent.category.DEFAULT" } },
            { $: { "android:name": "android.intent.category.BROWSABLE" } },
          ],
          data: [{ $: { "android:scheme": urlScheme } }],
        });
      }

      mainActivity["intent-filter"] = intentFilters;
    }

    return config;
  });

  return config;
};

export default withEMWDAT;
