#!/bin/zsh
set -e
cd ${0:A:h}
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
H=${HEAVY:-}
BUILT=${PHONE_BUILT:?Give PHONE_BUILT, a folder of your own for the iOS build}
node bundle.ts > /dev/null
$H xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath $BUILT CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= build | grep -E 'error:|BUILD'
(cd android && $H ./gradlew -q assembleDebug)
xcrun simctl install booted $BUILT/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch --terminate-running-process booted ai.yourcanvas.app > /dev/null
$ANDROID_HOME/platform-tools/adb install -r android/app/build/outputs/apk/debug/app-debug.apk > /dev/null
$ANDROID_HOME/platform-tools/adb shell am start -S -n ai.yourcanvas.app/.MainActivity > /dev/null
echo installed
