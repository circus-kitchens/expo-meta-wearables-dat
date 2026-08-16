require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# Load the spm_dependency helper from React Native
react_native_path = File.join(
  File.dirname(`node --print "require.resolve('react-native/package.json')"`),
  "scripts/react_native_pods"
)
require react_native_path

Pod::Spec.new do |s|
  s.name           = 'EMWDAT'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author']
  s.homepage       = package['homepage']
  # Meta Wearables DAT SDK 0.9 is built for iOS 17.2+ (see the 0.9.0 changelog:
  # "Minimum deployment target bumped from iOS 15.2 to iOS 17.2").
  s.platforms      = { :ios => '17.2' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/circus-kitchens/expo-meta-wearables-dat' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Meta Wearables DAT SDK via Swift Package Manager
  spm_dependency(s,
    url: 'https://github.com/facebook/meta-wearables-dat-ios',
    requirement: { kind: 'upToNextMinorVersion', minimumVersion: '0.9.0' },
    products: ['MWDATCore', 'MWDATCamera', 'MWDATMockDevice']
  )

  # Swift/Objective-C settings
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.swift'
end
