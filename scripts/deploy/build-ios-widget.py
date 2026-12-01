# -*- coding: utf-8 -*-
import argparse
import base64
import json
import os
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
BASE = SCRIPT_DIR.parents[1]
MANIFEST_PATH = BASE / "manifest.json"
WORKFLOW_FILE = "build-ios-widget.yml"
APPEX_REL = Path("uni_modules/poem-widget/utssdk/app-ios/Plugins/PoemWidget.appex")
IOS_RES_REL = Path("nativeResources/ios")
APP_GROUP = "group.com.poementer.app.widgets"
WIDGET_BUNDLE_ID = "com.poementer.app.PoemWidget"

WATCHED_PREFIXES = (
    "native/ios/PoemWidget/",
    ".github/workflows/build-ios-widget.yml",
    "manifest.json",
    "static/fonts/Huiwen-mincho-compressed.woff2",
)

SECRET_MAP = {
    "release": {
        "p12": "IOS_P12_BASE64",
        "password": "IOS_P12_PASSWORD",
        "profile": "IOS_WIDGET_PROFILE_BASE64",
    },
    "dev": {
        "p12": "IOS_DEV_P12_BASE64",
        "password": "IOS_DEV_P12_PASSWORD",
        "profile": "IOS_DEV_WIDGET_PROFILE_BASE64",
    },
}

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def log(msg):
    print(msg, flush=True)


def run_capture(cmd, cwd=BASE, input_text=None, check=True):
    proc = subprocess.run(
        [str(part) for part in cmd],
        cwd=str(cwd),
        input=input_text,
        text=True,
        encoding="utf-8",
        errors="replace",
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=CREATE_NO_WINDOW,
    )
    if check and proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(
            "命令执行失败（退出码 %d）：%s\n%s"
            % (proc.returncode, " ".join(str(p) for p in cmd), detail)
        )
    return proc


def run_stream(cmd, cwd=BASE):
    log("$ " + " ".join(str(part) for part in cmd))
    proc = subprocess.Popen(
        [str(part) for part in cmd],
        cwd=str(cwd),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        creationflags=CREATE_NO_WINDOW,
    )
    if proc.stdout is not None:
        for raw in iter(proc.stdout.readline, b""):
            text = raw.rstrip(b"\r\n")
            decoded = None
            for enc in ("utf-8", "gbk"):
                try:
                    decoded = text.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
            if decoded is None:
                decoded = text.decode("utf-8", "replace")
            log(decoded)
    return proc.wait()


def which_or_raise(name):
    found = shutil.which(name)
    if not found:
        raise FileNotFoundError("找不到命令：%s，请确认已安装并在 PATH 中。" % name)
    return found


def parse_mobileprovision(path):
    data = Path(path).read_bytes()
    start = data.find(b"<?xml")
    end = data.find(b"</plist>")
    if start == -1 or end == -1:
        raise ValueError("无法解析描述文件：%s" % path)
    plist_bytes = data[start : end + len(b"</plist>")]
    parsed = plistlib.loads(plist_bytes)
    entitlements = parsed.get("Entitlements") or {}
    app_id = str(entitlements.get("application-identifier") or "")
    groups = entitlements.get("com.apple.security.application-groups") or []
    get_task_allow = bool(entitlements.get("get-task-allow", False))
    exp = parsed.get("ExpirationDate")
    exp_str = exp.strftime("%Y-%m-%d") if hasattr(exp, "strftime") else str(exp or "")
    return {
        "name": str(parsed.get("Name") or Path(path).name),
        "uuid": str(parsed.get("UUID") or ""),
        "app_id": app_id,
        "groups": [str(g) for g in groups],
        "get_task_allow": get_task_allow,
        "has_devices": bool(parsed.get("ProvisionedDevices")),
        "expiration": exp_str,
        "profile_type": "dev" if get_task_allow else "release",
    }


def read_local_widget_status():
    result = {
        "profile_type": None,
        "profile_label": "未找到",
        "profile_name": "",
        "embedded_profile_type": None,
        "embedded_profile_label": "未找到",
        "embedded_profile_name": "",
        "resource_profile_type": None,
        "resource_profile_label": "未找到",
        "resource_profile_name": "",
        "profile_match": True,
        "version": "",
        "build": "",
        "manifest_version": "",
        "manifest_build": "",
        "appex_exists": False,
        "version_match": True,
    }
    try:
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        result["manifest_version"] = str(manifest.get("versionName") or "")
        result["manifest_build"] = str(manifest.get("versionCode") or "")
    except Exception:
        pass

    embedded_meta = None
    embedded_path = BASE / APPEX_REL / "embedded.mobileprovision"
    if embedded_path.is_file():
        try:
            embedded_meta = parse_mobileprovision(embedded_path)
            result["embedded_profile_type"] = embedded_meta["profile_type"]
            result["embedded_profile_label"] = "开发包" if embedded_meta["profile_type"] == "dev" else "发行包"
            result["embedded_profile_name"] = embedded_meta["name"]
        except Exception:
            result["embedded_profile_label"] = "描述文件损坏"

    resource_meta = None
    profile_path = BASE / IOS_RES_REL / "PoemWidget.mobileprovision"
    if profile_path.is_file():
        try:
            resource_meta = parse_mobileprovision(profile_path)
            result["resource_profile_type"] = resource_meta["profile_type"]
            result["resource_profile_label"] = "开发包" if resource_meta["profile_type"] == "dev" else "发行包"
            result["resource_profile_name"] = resource_meta["name"]
        except Exception:
            result["resource_profile_label"] = "描述文件损坏"

    primary_meta = embedded_meta or resource_meta
    if primary_meta is not None:
        result["profile_type"] = primary_meta["profile_type"]
        result["profile_label"] = "开发包" if primary_meta["profile_type"] == "dev" else "发行包"
        result["profile_name"] = primary_meta["name"]
        result["expiration"] = primary_meta["expiration"]
    elif embedded_path.is_file() or profile_path.is_file():
        result["profile_label"] = "描述文件损坏"

    if embedded_meta and resource_meta:
        if (
            embedded_meta["profile_type"] != resource_meta["profile_type"]
            or (embedded_meta["uuid"] and resource_meta["uuid"] and embedded_meta["uuid"] != resource_meta["uuid"])
        ):
            result["profile_match"] = False
    elif embedded_meta is not None or resource_meta is not None:
        result["profile_match"] = False

    info_plist = BASE / APPEX_REL / "Info.plist"
    if info_plist.is_file():
        result["appex_exists"] = True
        try:
            info = plistlib.loads(info_plist.read_bytes())
            result["version"] = str(info.get("CFBundleShortVersionString") or "")
            result["build"] = str(info.get("CFBundleVersion") or "")
        except Exception:
            pass

    if (
        result["version"]
        and result["manifest_version"]
        and (
            result["version"] != result["manifest_version"]
            or (result["build"] and result["manifest_build"] and result["build"] != result["manifest_build"])
        )
    ):
        result["version_match"] = False

    return result


def list_dirty_widget_files(git_exe):
    proc = run_capture([git_exe, "status", "--porcelain"], check=True)
    dirty = []
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        path = line[3:].strip()
        if " -> " in path:
            path = path.split(" -> ", 1)[1].strip()
        path = path.strip('"').replace("\\", "/")
        for prefix in WATCHED_PREFIXES:
            if prefix.endswith("/") and path.startswith(prefix):
                dirty.append(path)
                break
            if path == prefix:
                dirty.append(path)
                break
    return dirty


def get_existing_secrets(gh_exe):
    proc = run_capture([gh_exe, "secret", "list"], check=True)
    names = set()
    for line in proc.stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        name = re.split(r"\s+", line)[0]
        if name:
            names.add(name)
    return names


def set_secrets(profile, p12_path, profile_path, password):
    gh_exe = which_or_raise("gh")
    run_capture([gh_exe, "auth", "status"], check=True)

    p12_file = Path(p12_path)
    prof_file = Path(profile_path)
    if not p12_file.is_file():
        raise FileNotFoundError("找不到 .p12 证书文件：%s" % p12_file)
    if not prof_file.is_file():
        raise FileNotFoundError("找不到 .mobileprovision 描述文件：%s" % prof_file)
    if not password:
        raise ValueError("请输入 .p12 证书密码。")

    meta = parse_mobileprovision(prof_file)
    if not meta["app_id"].endswith("." + WIDGET_BUNDLE_ID):
        raise ValueError(
            "描述文件 App ID 不匹配：期望以 .%s 结尾，实际为 %s"
            % (WIDGET_BUNDLE_ID, meta["app_id"])
        )
    if APP_GROUP not in meta["groups"]:
        raise ValueError(
            "描述文件缺少 App Group：%s（当前：%s）" % (APP_GROUP, ", ".join(meta["groups"]))
        )
    if profile == "dev" and not meta["get_task_allow"]:
        raise ValueError(
            "所选描述文件 (%s) 是发行版（get-task-allow=false），不能用于开发包。" % meta["name"]
        )
    if profile == "release" and meta["get_task_allow"]:
        raise ValueError(
            "所选描述文件 (%s) 是开发版（get-task-allow=true），不能用于发行包。" % meta["name"]
        )

    p12_b64 = base64.b64encode(p12_file.read_bytes()).decode("ascii")
    prof_b64 = base64.b64encode(prof_file.read_bytes()).decode("ascii")

    secret_names = SECRET_MAP[profile]
    label = "开发包" if profile == "dev" else "发行包"
    log("正在上传 iOS 小组件【%s】签名 Secrets 到 GitHub..." % label)

    run_capture([gh_exe, "secret", "set", secret_names["p12"]], input_text=p12_b64, check=True)
    log("  ✓ 已更新 %s (%s)" % (secret_names["p12"], p12_file.name))

    run_capture([gh_exe, "secret", "set", secret_names["password"]], input_text=password, check=True)
    log("  ✓ 已更新 %s" % secret_names["password"])

    run_capture([gh_exe, "secret", "set", secret_names["profile"]], input_text=prof_b64, check=True)
    log("  ✓ 已更新 %s (%s，有效期至 %s)" % (secret_names["profile"], meta["name"], meta["expiration"]))

    log("GitHub Secrets 配置完成！")


def find_artifact_root(download_dir):
    root_path = Path(download_dir)
    if (root_path / APPEX_REL).is_dir():
        return root_path
    for child in root_path.iterdir():
        if child.is_dir() and (child / APPEX_REL).is_dir():
            return child
    for candidate in root_path.rglob("PoemWidget.appex"):
        if candidate.is_dir():
            # candidate is .../<root>/uni_modules/poem-widget/utssdk/app-ios/Plugins/PoemWidget.appex
            parts = candidate.parts
            try:
                idx = parts.index("uni_modules")
                return Path(*parts[:idx])
            except ValueError:
                continue
    raise FileNotFoundError("下载的 Artifact 中未找到 %s" % APPEX_REL)


def apply_artifact(artifact_root, sign_mode):
    src_appex = artifact_root / APPEX_REL
    src_ios_res = artifact_root / IOS_RES_REL

    required_files = [
        src_appex / "Info.plist",
        src_appex / "Huiwen-mincho.ttf",
        src_ios_res / "UniApp.entitlements",
        src_ios_res / "ios-extension.json",
    ]
    if sign_mode == "signed":
        required_files.append(src_ios_res / "PoemWidget.mobileprovision")

    for req in required_files:
        if not req.is_file():
            raise FileNotFoundError("构建产物缺少必要文件：%s" % req)

    dst_appex = BASE / APPEX_REL
    dst_ios_res = BASE / IOS_RES_REL
    dst_appex.parent.mkdir(parents=True, exist_ok=True)
    dst_ios_res.mkdir(parents=True, exist_ok=True)

    if dst_appex.exists():
        shutil.rmtree(dst_appex)
    shutil.copytree(src_appex, dst_appex)
    log("  ✓ 已覆盖 %s" % APPEX_REL)

    for filename in ("PoemWidget.mobileprovision", "UniApp.entitlements", "ios-extension.json"):
        src_file = src_ios_res / filename
        if src_file.is_file():
            shutil.copy2(src_file, dst_ios_res / filename)
            log("  ✓ 已覆盖 %s" % (IOS_RES_REL / filename))


def list_recent_runs(gh_exe, branch):
    proc = run_capture(
        [
            gh_exe,
            "run",
            "list",
            "--workflow",
            WORKFLOW_FILE,
            "--branch",
            branch,
            "--limit",
            "10",
            "--json",
            "databaseId,status,conclusion,url,createdAt",
        ],
        check=True,
    )
    return json.loads(proc.stdout or "[]")


def run_build(profile, sign_mode="signed", auto_push=True):
    profile_label = "开发包 (dev)" if profile == "dev" else "发行包 (release)"
    log("目标类型：iOS 桌面小组件 - %s（签名模式：%s）" % (profile_label, sign_mode))

    git_exe = which_or_raise("git")
    gh_exe = which_or_raise("gh")

    log("\n[1/6] 检查 GitHub 登录与本地分支状态...")
    run_capture([gh_exe, "auth", "status"], check=True)
    branch = run_capture([git_exe, "rev-parse", "--abbrev-ref", "HEAD"], check=True).stdout.strip()
    if not branch or branch == "HEAD":
        raise RuntimeError("当前处于游离 HEAD 状态，请先切换到具体分支（如 main）。")

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    version_name = str(manifest.get("versionName") or "")
    version_code = str(manifest.get("versionCode") or "")
    log("  当前分支：%s | manifest 版本：v%s (%s)" % (branch, version_name, version_code))

    dirty_files = list_dirty_widget_files(git_exe)
    if dirty_files:
        log("  ⚠ 检测到以下与 iOS 小组件/构建相关的未提交改动：")
        for f in dirty_files:
            log("    - %s" % f)
        if ".github/workflows/build-ios-widget.yml" in dirty_files:
            raise RuntimeError(
                ".github/workflows/build-ios-widget.yml 有未提交的本地修改。\n"
                "GitHub Actions 只能读取远端仓库的 workflow 文件，请先 git commit 后再构建。"
            )
        log("  ⚠ 注意：未提交的本地改动不会进入 GitHub Actions 构建，将使用已提交代码。")

    log("\n[2/6] 检查并同步 Git 提交到远端...")
    if auto_push:
        upstream_check = run_capture(
            [git_exe, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
            check=False,
        )
        if upstream_check.returncode != 0:
            log("  当前分支尚未关联远端，正在推送到 origin/%s ..." % branch)
            code = run_stream([git_exe, "push", "-u", "origin", branch])
            if code != 0:
                raise RuntimeError("git push 失败（退出码 %d）。" % code)
        else:
            ahead_str = run_capture(
                [git_exe, "rev-list", "--count", "@{u}..HEAD"], check=True
            ).stdout.strip()
            ahead = int(ahead_str or "0")
            if ahead > 0:
                log("  检测到本地领先远端 %d 个提交，正在自动 git push ..." % ahead)
                code = run_stream([git_exe, "push"])
                if code != 0:
                    raise RuntimeError("git push 失败（退出码 %d）。" % code)
            else:
                log("  本地分支已与远端同步，无需 push。")
    else:
        log("  已跳过 git push（--no-push）。")

    log("\n[3/6] 检查 GitHub Secrets 配置...")
    if sign_mode == "signed":
        existing = get_existing_secrets(gh_exe)
        required = list(SECRET_MAP[profile].values())
        missing = [s for s in required if s not in existing]
        if missing:
            raise RuntimeError(
                "缺少【%s】所需的 GitHub Secrets：%s\n"
                "请先点击工具中的「配置 iOS 小组件签名 Secrets」一键上传对应证书与描述文件。"
                % (profile_label, ", ".join(missing))
            )
        log("  ✓ 所需 Secrets 已就绪：%s" % ", ".join(required))
    else:
        log("  unsigned 模式，跳过 Secrets 检查。")

    log("\n[4/6] 触发 GitHub Actions 构建工作流...")
    before_runs = list_recent_runs(gh_exe, branch)
    before_ids = {int(r["databaseId"]) for r in before_runs}

    trigger_cmd = [
        gh_exe,
        "workflow",
        "run",
        WORKFLOW_FILE,
        "--ref",
        branch,
        "-f",
        "build_profile=%s" % profile,
        "-f",
        "sign_mode=%s" % sign_mode,
    ]
    run_capture(trigger_cmd, check=True)
    log("  ✓ 已发送触发请求，正在等待 GitHub 创建任务...")

    new_run = None
    deadline = time.time() + 60
    while time.time() < deadline:
        time.sleep(2)
        current_runs = list_recent_runs(gh_exe, branch)
        candidates = [r for r in current_runs if int(r["databaseId"]) not in before_ids]
        if candidates:
            new_run = max(candidates, key=lambda r: int(r["databaseId"]))
            break

    if not new_run:
        raise RuntimeError("触发工作流后 60 秒内未找到新的运行记录，请到 GitHub Actions 页面确认。")

    run_id = str(new_run["databaseId"])
    run_url = str(new_run.get("url") or "")
    log("  ✓ 已定位任务 #%s" % run_id)
    if run_url:
        log("  构建页面：%s" % run_url)

    log("\n[5/6] 等待 GitHub Actions (macos-latest) 编译并签名...")
    watch_code = run_stream([gh_exe, "run", "watch", run_id, "--interval", "5", "--exit-status"])
    if watch_code != 0:
        raise RuntimeError(
            "GitHub Actions 构建失败（退出码 %d）。\n请查看构建日志：%s" % (watch_code, run_url)
        )

    log("\n[6/6] 下载构建产物并覆盖到本地项目...")
    tmp_dir = tempfile.mkdtemp(prefix="poem-widget-artifact-")
    try:
        dl_code = run_stream([gh_exe, "run", "download", run_id, "--dir", tmp_dir])
        if dl_code != 0:
            raise RuntimeError("下载 Artifact 失败（退出码 %d）。" % dl_code)
        artifact_root = find_artifact_root(tmp_dir)
        apply_artifact(artifact_root, sign_mode)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    status = read_local_widget_status()
    log("\n" + "-" * 60)
    log("iOS 小组件产物已更新完成！")
    log("  当前类型：%s（%s）" % (status["profile_label"], status["profile_name"] or "无描述文件"))
    log("  扩展版本：v%s (build %s)" % (status["version"], status["build"]))
    if profile == "dev":
        log("  下一步：在 HBuilderX 中使用【开发描述文件（poementer.mobileprovision）】打自定义调试基座 / 开发整包。")
    else:
        log("  下一步：在 HBuilderX 中使用【发行描述文件（distribution.mobileprovision）】打 App Store 发行整包。")
    log("-" * 60)


def main():
    parser = argparse.ArgumentParser(description="poementer iOS 桌面小组件自动构建工具")
    parser.add_argument("--profile", choices=("dev", "release"), default="release")
    parser.add_argument("--sign-mode", choices=("signed", "unsigned"), default="signed")
    parser.add_argument("--no-push", action="store_true", help="不自动执行 git push")
    parser.add_argument("--status", action="store_true", help="仅输出当前本地小组件状态 JSON")
    parser.add_argument("--set-secrets", action="store_true", help="上传证书与描述文件到 GitHub Secrets")
    parser.add_argument("--p12", help=".p12 证书路径（配合 --set-secrets）")
    parser.add_argument("--profile-file", help=".mobileprovision 路径（配合 --set-secrets）")
    args = parser.parse_args()

    try:
        if args.status:
            print(json.dumps(read_local_widget_status(), ensure_ascii=False))
            return 0
        if args.set_secrets:
            password = sys.stdin.read().strip()
            set_secrets(args.profile, args.p12, args.profile_file, password)
            return 0
        run_build(args.profile, sign_mode=args.sign_mode, auto_push=not args.no_push)
        return 0
    except Exception as exc:
        log("\n[错误] %s" % exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
