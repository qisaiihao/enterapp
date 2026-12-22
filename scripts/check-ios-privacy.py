"""只读检查 HBuilderX 正式 IPA 中的构建号、追踪权限和隐私清单。"""
import argparse
import json
import plistlib
import re
import sys
from pathlib import Path
from zipfile import ZipFile, BadZipFile

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / "unpackage/release/apk"
BUNDLE_ID = "com.poementer.app"
ATT = "NSUserTrackingUsageDescription"


def latest_ipa(appid):
    files = [p for p in RELEASE.glob(f"{appid}_*.ipa") if "_phone_" not in p.name]
    if not files:
        raise ValueError("未找到正式包，请先云打包或使用 npm run check:ios-privacy -- 路径.ipa")
    return max(files, key=lambda p: p.stat().st_mtime_ns)


def check(ipa, manifest):
    errors = []
    print(f"检查 {ipa}")
    with ZipFile(ipa) as archive:
        mains = [name for name in archive.namelist()
                 if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", name)]
        if len(mains) != 1:
            raise ValueError("IPA 中未找到唯一的主应用 Info.plist")
        main = mains[0]
        info = plistlib.loads(archive.read(main))
        bundle = info.get("CFBundleIdentifier")
        version = info.get("CFBundleShortVersionString")
        build = str(info.get("CFBundleVersion"))
        print(f"{bundle}  {version} ({build})")
        if bundle != BUNDLE_ID:
            errors.append(f"Bundle ID 应为 {BUNDLE_ID}")
        if version != manifest["versionName"] or build != str(manifest["versionCode"]):
            errors.append(f"与当前项目版本 {manifest['versionName']} ({manifest['versionCode']}) 不符，请核对所选 IPA")

        # 云打包可能补写权限，必须读取最终产物。DCLOUD_AD_ID 本身不代表启用了追踪。
        if ATT in info:
            errors.append(f"{main} 含有 {ATT}，请检查 IDFA 开关、广告组件和云打包选项")
        for name in archive.namelist():
            if not name.startswith(main[:-len("Info.plist")]):
                continue
            if name.endswith(".appex/Info.plist") and ATT in plistlib.loads(archive.read(name)):
                errors.append(f"{name} 含有 {ATT}")
            if name.endswith("/PrivacyInfo.xcprivacy"):
                privacy = plistlib.loads(archive.read(name))
                if privacy.get("NSPrivacyTracking") or privacy.get("NSPrivacyTrackingDomains"):
                    errors.append(f"{name} 声明了追踪或追踪域名")
                for item in privacy.get("NSPrivacyCollectedDataTypes", []):
                    if item.get("NSPrivacyCollectedDataTypeTracking"):
                        errors.append(f"{name} 声明 {item.get('NSPrivacyCollectedDataType')} 用于追踪")
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa", nargs="?", type=Path, help="默认检查 unpackage/release/apk 中本项目最新的正式 IPA")
    args = parser.parse_args()
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8-sig"))
    errors = check(args.ipa or latest_ipa(manifest["appid"]), manifest)
    if errors:
        for error in errors:
            print(f"[FAIL] {error}")
        return 1
    print(f"[PASS] 应用和版本匹配，未发现 {ATT} 或隐私清单中的追踪声明。")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        sys.exit(main())
    except (OSError, ValueError, BadZipFile, plistlib.InvalidFileException) as exc:
        print(f"[ERROR] 无法检查 IPA，{exc}")
        sys.exit(2)
