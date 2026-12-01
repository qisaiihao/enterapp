# -*- coding: utf-8 -*-
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

SCRIPT_DIR = Path(__file__).resolve().parent
BASE = SCRIPT_DIR.parents[1]
MANIFEST_CONFIG = BASE / "manifest.json"
ANDROID_PRIVACY_CONFIG = BASE / "androidPrivacy.json"
APK_DIR = BASE / "unpackage" / "release" / "apk"
APK_TARGET = APK_DIR / "app-release.apk"
APK_SCRIPT = SCRIPT_DIR / "deploy-apk.py"
IOS_WIDGET_SCRIPT = SCRIPT_DIR / "build-ios-widget.py"
WEB_SCRIPT = SCRIPT_DIR / "deploy-web.ps1"
MP_POST_SCRIPT = BASE / "scripts" / "post-build-mp-weixin.js"
MP_UPLOAD_SCRIPT = SCRIPT_DIR / "upload-mp-weixin.cjs"
MP_BUILD_CLI_DIR = BASE / "dist" / "build" / "mp-weixin"
MP_BUILD_HBX_DIR = BASE / "unpackage" / "dist" / "build" / "mp-weixin"
DEFAULT_MP_UPLOAD_KEY = Path(
    r"C:\Users\qisaihao\Desktop\enterkeydocs\04_代码开发\密钥\小程序上传的key.key"
)
DEFAULT_IOS_CERT_DIR = Path(
    r"C:\Users\qisaihao\Desktop\enterkeydocs\04_代码开发\签名证书\ios_cert"
)

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

PYTHON_EXE = Path(sys.executable)
if PYTHON_EXE.name.lower() == "pythonw.exe":
    console_python = PYTHON_EXE.with_name("python.exe")
    if console_python.exists():
        PYTHON_EXE = console_python


def format_size(num):
    value = float(num)
    for unit in ("B", "KB", "MB", "GB"):
        if value < 1024 or unit == "GB":
            if unit == "B":
                return "%d B" % int(value)
            return "%.1f %s" % (value, unit)
        value /= 1024
    return "%d B" % num


class DeployTool:
    def __init__(self, root):
        self.root = root
        self.queue = queue.Queue()
        self.busy = False

        root.title("poementer 部署工具")
        root.geometry("960x760")
        root.minsize(780, 620)

        self.status = tk.StringVar(value="就绪")
        self.apk_info = tk.StringVar(value="正在扫描 APK...")
        self.mp_status = tk.StringVar(value="正在检测小程序构建产物...")
        self.android_privacy_mode = tk.StringVar()
        self.ios_widget_status = tk.StringVar(value="正在检测本地 iOS 小组件...")

        self._build_ui()
        self.refresh_apk_info()
        self.refresh_mp_status()
        self.refresh_android_privacy_mode()
        self.refresh_ios_widget_status()
        self.root.after(100, self._poll_queue)

    def _build_ui(self):
        main = ttk.Frame(self.root, padding=14)
        main.pack(fill="both", expand=True)

        title = ttk.Label(
            main, text="poementer 部署工具", font=("Microsoft YaHei UI", 17, "bold")
        )
        title.pack(anchor="w")

        info = ttk.Label(main, textvariable=self.apk_info, foreground="#555555")
        info.pack(anchor="w", pady=(4, 12))

        style = ttk.Style()
        try:
            style.configure("Action.TButton", padding=(12, 9))
        except tk.TclError:
            pass

        actions = ttk.Frame(main)
        actions.pack(fill="x", pady=(0, 12))

        self.btn_apk = ttk.Button(
            actions,
            text="准备并上传 APK",
            style="Action.TButton",
            command=self.on_upload_apk,
        )
        self.btn_web = ttk.Button(
            actions,
            text="部署网页版",
            style="Action.TButton",
            command=self.on_deploy_web,
        )

        self.btn_apk.pack(side="left", padx=(0, 8))
        self.btn_web.pack(side="left")

        mp_frame = ttk.LabelFrame(main, text="微信小程序（构建与 CI 上传）", padding=6)
        mp_frame.pack(fill="x", pady=(0, 12))
        mp_btns = ttk.Frame(mp_frame)
        mp_btns.pack(fill="x")
        self.btn_mp_build_upload = ttk.Button(
            mp_btns,
            text="构建并上传小程序",
            command=lambda: self.on_upload_mp(build_first=True),
        )
        self.btn_mp_upload = ttk.Button(
            mp_btns,
            text="仅上传小程序",
            command=lambda: self.on_upload_mp(build_first=False),
        )
        self.btn_mp = ttk.Button(
            mp_btns,
            text="仅构建小程序",
            command=self.on_build_mp,
        )
        self.btn_mp_post = ttk.Button(
            mp_btns,
            text="仅小程序后处理",
            command=self.on_mp_post,
        )
        self.btn_mp_build_upload.pack(side="left", padx=(0, 8))
        self.btn_mp_upload.pack(side="left", padx=(0, 8))
        self.btn_mp.pack(side="left", padx=(0, 8))
        self.btn_mp_post.pack(side="left")
        ttk.Label(
            mp_frame,
            textvariable=self.mp_status,
            foreground="#555555",
        ).pack(anchor="w", pady=(6, 0))

        android_packaging = ttk.LabelFrame(main, text="Android 打包模式", padding=6)
        android_packaging.pack(fill="x", pady=(0, 12))
        self.btn_privacy_channel = ttk.Button(
            android_packaging,
            text="切换为 OPPO / 华为渠道包",
            command=lambda: self.on_switch_android_privacy("oppo-huawei"),
        )
        self.btn_privacy_default = ttk.Button(
            android_packaging,
            text="切换为普通包",
            command=lambda: self.on_switch_android_privacy("default"),
        )
        self.btn_privacy_channel.pack(side="left", padx=(0, 8))
        self.btn_privacy_default.pack(side="left", padx=(0, 12))
        ttk.Label(android_packaging, textvariable=self.android_privacy_mode).pack(side="left")

        ios_widget_frame = ttk.LabelFrame(
            main, text="iOS 桌面小组件（GitHub Actions 自动构建）", padding=6
        )
        ios_widget_frame.pack(fill="x", pady=(0, 12))
        ios_widget_btns = ttk.Frame(ios_widget_frame)
        ios_widget_btns.pack(fill="x")
        self.btn_ios_widget_dev = ttk.Button(
            ios_widget_btns,
            text="构建小组件（开发包）",
            command=lambda: self.on_build_ios_widget("dev"),
        )
        self.btn_ios_widget_release = ttk.Button(
            ios_widget_btns,
            text="构建小组件（发行包）",
            command=lambda: self.on_build_ios_widget("release"),
        )
        self.btn_ios_widget_secrets = ttk.Button(
            ios_widget_btns,
            text="配置签名 Secrets",
            command=self.on_configure_ios_widget_secrets,
        )
        self.btn_ios_widget_dev.pack(side="left", padx=(0, 8))
        self.btn_ios_widget_release.pack(side="left", padx=(0, 8))
        self.btn_ios_widget_secrets.pack(side="left")
        ttk.Label(
            ios_widget_frame,
            textvariable=self.ios_widget_status,
            foreground="#555555",
        ).pack(anchor="w", pady=(6, 0))

        log_frame = ttk.LabelFrame(main, text="运行日志", padding=6)
        log_frame.pack(fill="both", expand=True)

        self.log_text = tk.Text(
            log_frame,
            wrap="word",
            state="disabled",
            font=("Microsoft YaHei UI", 9),
            background="#1e1e1e",
            foreground="#d4d4d4",
            insertbackground="#d4d4d4",
            relief="flat",
            padx=8,
            pady=8,
        )
        scroll = ttk.Scrollbar(log_frame, orient="vertical", command=self.log_text.yview)
        self.log_text.configure(yscrollcommand=scroll.set)
        self.log_text.pack(side="left", fill="both", expand=True)
        scroll.pack(side="right", fill="y")

        bottom = ttk.Frame(main)
        bottom.pack(fill="x", pady=(10, 0))
        ttk.Label(bottom, textvariable=self.status).pack(side="left")
        ttk.Button(bottom, text="打开项目目录", command=self.open_project).pack(
            side="right", padx=(8, 0)
        )
        ttk.Button(bottom, text="清空日志", command=self.clear_log).pack(side="right")

        self.action_buttons = [
            self.btn_apk,
            self.btn_web,
            self.btn_mp_build_upload,
            self.btn_mp_upload,
            self.btn_mp,
            self.btn_mp_post,
            self.btn_privacy_channel,
            self.btn_privacy_default,
            self.btn_ios_widget_dev,
            self.btn_ios_widget_release,
            self.btn_ios_widget_secrets,
        ]

    def append_log(self, text):
        self.log_text.configure(state="normal")
        self.log_text.insert("end", text)
        self.log_text.see("end")
        self.log_text.configure(state="disabled")

    def set_busy(self, busy):
        self.busy = busy
        state = "disabled" if busy else "normal"
        for button in self.action_buttons:
            button.configure(state=state)

    def refresh_apk_info(self):
        try:
            source, target = self.find_latest_apk()
            stat = source.stat()
            mtime = time.strftime("%Y-%m-%d %H:%M", time.localtime(stat.st_mtime))
            text = "最新 APK：%s（%s，%s）" % (
                source.name,
                format_size(stat.st_size),
                mtime,
            )
            if source != target:
                text += "  →  将重命名为 app-release.apk"
            self.apk_info.set(text)
        except Exception as exc:
            self.apk_info.set("最新 APK：未找到（%s）" % exc)

    def read_manifest_version(self):
        try:
            data = json.loads(MANIFEST_CONFIG.read_text(encoding="utf-8"))
            ver = str(data.get("versionName") or "").strip()
            if ver:
                return ver
        except (OSError, ValueError, TypeError):
            pass
        return "1.0.0"

    def find_mp_builds(self):
        builds = []
        for key, label, path in (
            ("cli", "CLI 构建 (dist/build/mp-weixin)", MP_BUILD_CLI_DIR),
            ("hbx", "HBuilderX 构建 (unpackage/dist/build/mp-weixin)", MP_BUILD_HBX_DIR),
        ):
            app_json = path / "app.json"
            if app_json.is_file():
                mtime = app_json.stat().st_mtime
                builds.append((key, label, path, mtime))
        builds.sort(key=lambda item: item[3], reverse=True)
        return builds

    def refresh_mp_status(self):
        builds = self.find_mp_builds()
        if builds:
            _key, _label, path, mtime = builds[0]
            rel = path.relative_to(BASE).as_posix()
            mtime_str = time.strftime("%Y-%m-%d %H:%M", time.localtime(mtime))
            build_text = "最新构建：%s（%s）" % (rel, mtime_str)
        else:
            build_text = "最新构建：未找到（请先构建）"
        key_text = "上传密钥：已就绪" if DEFAULT_MP_UPLOAD_KEY.is_file() else "上传密钥：未找到默认文件"
        self.mp_status.set("%s  |  %s" % (build_text, key_text))

    def refresh_android_privacy_mode(self):
        try:
            prompt = json.loads(ANDROID_PRIVACY_CONFIG.read_text(encoding="utf-8"))["prompt"]
            mode = {"none": "普通包", "template": "OPPO / 华为渠道包"}.get(prompt, "未知")
        except (OSError, ValueError, KeyError, TypeError):
            mode = "无法读取"
        self.android_privacy_mode.set("当前模式：%s" % mode)

    def refresh_ios_widget_status(self):
        if not IOS_WIDGET_SCRIPT.is_file():
            self.ios_widget_status.set("当前本地小组件：缺少 build-ios-widget.py")
            return
        try:
            proc = subprocess.run(
                [str(PYTHON_EXE), str(IOS_WIDGET_SCRIPT), "--status"],
                cwd=str(BASE),
                env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=CREATE_NO_WINDOW,
                timeout=10,
            )
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.strip() or "状态检查失败")
            data = json.loads(proc.stdout)
            if not data.get("appex_exists"):
                self.ios_widget_status.set("当前本地小组件：未找到 PoemWidget.appex")
                return
            label = data.get("profile_label") or "未知"
            profile_name = data.get("profile_name") or "无描述文件"
            ver = data.get("version") or "?"
            build = data.get("build") or "?"
            text = "当前本地：%s（%s，v%s / build %s）" % (
                label,
                profile_name,
                ver,
                build,
            )
            if not data.get("profile_match", True):
                text += "  ⚠ appex(%s) 与 nativeResources(%s) 签名不一致，请重新构建" % (
                    data.get("embedded_profile_label") or "缺失",
                    data.get("resource_profile_label") or "缺失",
                )
            if not data.get("version_match", True):
                text += "  ⚠ 与 manifest (v%s / %s) 不一致" % (
                    data.get("manifest_version") or "?",
                    data.get("manifest_build") or "?",
                )
            self.ios_widget_status.set(text)
        except Exception as exc:
            self.ios_widget_status.set("当前本地小组件：无法读取（%s）" % exc)

    def find_latest_apk(self):
        if not APK_DIR.is_dir():
            raise FileNotFoundError("目录不存在：%s" % APK_DIR)

        candidates = [
            p
            for p in APK_DIR.glob("*.apk")
            if p.is_file() and p.name.lower() != "app-release.apk"
        ]
        newest = max(candidates, key=lambda p: p.stat().st_mtime, default=None)

        if newest is None:
            if APK_TARGET.is_file():
                return APK_TARGET, APK_TARGET
            raise FileNotFoundError("没有找到 .apk 文件")

        if APK_TARGET.is_file():
            if newest.stat().st_mtime > APK_TARGET.stat().st_mtime:
                return newest, APK_TARGET
            return APK_TARGET, APK_TARGET
        return newest, APK_TARGET

    def _which(self, name):
        path = shutil.which(name)
        if not path:
            raise FileNotFoundError("找不到命令：%s，请确认已安装并在 PATH 中。" % name)
        return path

    def _decode(self, raw):
        raw = raw.rstrip(b"\r\n")
        for encoding in ("utf-8", "gbk"):
            try:
                return raw.decode(encoding) + "\n"
            except UnicodeDecodeError:
                continue
        return raw.decode("utf-8", "replace") + "\n"

    def _exec(self, cmd, cwd=BASE, env_extra=None, stdin_text=None):
        self.queue.put("\n$ %s\n" % " ".join(str(part) for part in cmd))
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUTF8"] = "1"
        if env_extra:
            env.update(env_extra)

        process = subprocess.Popen(
            [str(part) for part in cmd],
            cwd=str(cwd),
            env=env,
            stdin=subprocess.PIPE if stdin_text is not None else subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            creationflags=CREATE_NO_WINDOW,
        )
        if stdin_text is not None and process.stdin is not None:
            try:
                process.stdin.write(stdin_text.encode("utf-8"))
                process.stdin.close()
            except OSError:
                pass
        if process.stdout is not None:
            for raw in iter(process.stdout.readline, b""):
                self.queue.put(self._decode(raw))
        code = process.wait()
        self.queue.put("\n[退出码] %d\n" % code)
        return code

    def _start_worker(self, label, worker):
        self.set_busy(True)
        self.status.set("正在执行：%s" % label)
        self.append_log("\n" + "=" * 72 + "\n[任务] %s\n" % label + "=" * 72 + "\n")

        def run():
            try:
                worker()
            except Exception as exc:
                self.queue.put("\n[错误] %s\n" % exc)
                self.queue.put(("done", 1, label))

        threading.Thread(target=run, daemon=True).start()

    def _poll_queue(self):
        while True:
            try:
                item = self.queue.get_nowait()
            except queue.Empty:
                break

            if isinstance(item, tuple) and item and item[0] == "done":
                code = item[1]
                label = item[2] if len(item) > 2 else "任务"
                self.set_busy(False)
                self.refresh_apk_info()
                self.refresh_mp_status()
                self.refresh_android_privacy_mode()
                self.refresh_ios_widget_status()
                if code == 0:
                    self.status.set("%s 完成" % label)
                    self.append_log("\n[完成] %s\n" % label)
                    messagebox.showinfo("完成", "%s 已完成。" % label)
                else:
                    self.status.set("%s 失败（退出码 %s）" % (label, code))
                    self.append_log("\n[失败] %s，退出码 %s\n" % (label, code))
                    messagebox.showerror(
                        "失败", "%s 失败，退出码 %s。请查看日志。" % (label, code)
                    )
            else:
                self.append_log(item)

        self.root.after(100, self._poll_queue)

    def on_upload_apk(self):
        if self.busy:
            return
        if not APK_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 deploy-apk.py")
            return

        try:
            source, target = self.find_latest_apk()
        except Exception as exc:
            messagebox.showerror("错误", str(exc))
            return

        stat = source.stat()
        mtime = time.strftime("%Y-%m-%d %H:%M", time.localtime(stat.st_mtime))
        if source == target:
            detail = "将上传当前 app-release.apk（%s，%s）。" % (
                format_size(stat.st_size),
                mtime,
            )
        else:
            detail = (
                "将把最新包 %s（%s，%s）重命名为 app-release.apk 并上传。\n\n"
                "原 app-release.apk 会被覆盖。"
                % (source.name, format_size(stat.st_size), mtime)
            )
        if not messagebox.askyesno("确认上传 APK", detail + "\n\n继续吗？"):
            return

        def worker():
            if source != target:
                os.replace(str(source), str(target))
                self.queue.put("已将 %s 重命名为 app-release.apk\n" % source.name)
            code = self._exec([PYTHON_EXE, APK_SCRIPT])
            self.queue.put(("done", code, "APK 上传"))

        self._start_worker("准备并上传 APK", worker)

    def on_deploy_web(self):
        if self.busy:
            return
        if not WEB_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 deploy-web.ps1")
            return
        if not messagebox.askyesno(
            "确认部署网页版",
            "将把 unpackage\\dist\\build\\web 部署到腾讯云 CloudBase。\n\n继续吗？",
        ):
            return

        def worker():
            powershell = self._which("powershell.exe")
            code = self._exec(
                [
                    powershell,
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                    WEB_SCRIPT,
                ],
                env_extra={"DEPLOY_NO_OPEN": "1", "DEPLOY_NO_PAUSE": "1"},
            )
            self.queue.put(("done", code, "网页版部署"))

        self._start_worker("部署网页版", worker)

    def on_build_mp(self):
        if self.busy:
            return
        if not MP_POST_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 scripts/post-build-mp-weixin.js")
            return

        def worker():
            npm = self._which("npm.cmd")
            node = self._which("node.exe")
            code = self._exec([npm, "run", "build:mp-weixin"])
            if code == 0:
                code = self._exec([node, MP_POST_SCRIPT])
            self.queue.put(("done", code, "小程序构建"))

        self._start_worker("构建小程序（编译 + 后处理）", worker)

    def on_mp_post(self):
        if self.busy:
            return
        if not MP_POST_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 scripts/post-build-mp-weixin.js")
            return

        def worker():
            node = self._which("node.exe")
            code = self._exec([node, MP_POST_SCRIPT])
            self.queue.put(("done", code, "小程序后处理"))

        self._start_worker("小程序后处理", worker)

    def on_upload_mp(self, build_first=False):
        if self.busy:
            return
        if not MP_UPLOAD_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 scripts/deploy/upload-mp-weixin.cjs")
            return

        builds = self.find_mp_builds()
        if not build_first and not builds:
            messagebox.showerror(
                "错误",
                "未找到小程序构建产物（dist/build/mp-weixin 或 unpackage/dist/build/mp-weixin）。\n\n请先点击「构建并上传小程序」或「仅构建小程序」。",
            )
            return

        dialog = tk.Toplevel(self.root)
        dialog.title("构建并上传微信小程序" if build_first else "上传微信小程序")
        dialog.transient(self.root)
        dialog.grab_set()
        dialog.resizable(False, False)

        container = ttk.Frame(dialog, padding=14)
        container.pack(fill="both", expand=True)

        version_var = tk.StringVar(value=self.read_manifest_version())
        desc_var = tk.StringVar(value="通过部署工具上传")
        key_var = tk.StringVar(
            value=str(DEFAULT_MP_UPLOAD_KEY) if DEFAULT_MP_UPLOAD_KEY.is_file() else ""
        )
        robot_var = tk.StringVar(value="1")
        post_process_var = tk.BooleanVar(value=True)
        default_dir = str(MP_BUILD_CLI_DIR if build_first else builds[0][2])
        target_dir_var = tk.StringVar(value=default_dir)

        row = 0
        ttk.Label(container, text="版本号：").grid(row=row, column=0, sticky="w", pady=4)
        version_entry = ttk.Entry(container, textvariable=version_var, width=50)
        version_entry.grid(row=row, column=1, columnspan=2, sticky="we", pady=4)

        row += 1
        ttk.Label(container, text="版本备注：").grid(row=row, column=0, sticky="w", pady=4)
        desc_entry = ttk.Entry(container, textvariable=desc_var, width=50)
        desc_entry.grid(row=row, column=1, columnspan=2, sticky="we", pady=4)

        row += 1
        ttk.Label(container, text="上传密钥：").grid(row=row, column=0, sticky="w", pady=4)
        ttk.Entry(container, textvariable=key_var, width=42).grid(
            row=row, column=1, padx=(0, 6), pady=4, sticky="we"
        )

        def browse_key():
            initial = (
                str(DEFAULT_MP_UPLOAD_KEY.parent)
                if DEFAULT_MP_UPLOAD_KEY.parent.is_dir()
                else str(BASE)
            )
            chosen = filedialog.askopenfilename(
                parent=dialog,
                title="选择微信小程序代码上传密钥 (.key)",
                initialdir=initial,
                filetypes=[("密钥文件", "*.key"), ("所有文件", "*.*")],
            )
            if chosen:
                key_var.set(chosen)

        ttk.Button(container, text="浏览...", command=browse_key).grid(row=row, column=2, pady=4)

        row += 1
        ttk.Label(container, text="CI 机器人：").grid(row=row, column=0, sticky="w", pady=4)
        robot_spin = ttk.Spinbox(
            container, from_=1, to=30, textvariable=robot_var, width=8
        )
        robot_spin.grid(row=row, column=1, sticky="w", pady=4)

        row += 1
        if build_first:
            ttk.Label(
                container,
                text="将先执行 npm run build:mp-weixin（含后处理与体积检查），再上传 dist/build/mp-weixin。",
                foreground="#555555",
            ).grid(row=row, column=0, columnspan=3, sticky="w", pady=(8, 4))
        else:
            ttk.Label(container, text="构建目录：").grid(
                row=row, column=0, sticky="nw", pady=(8, 4)
            )
            dir_box = ttk.Frame(container)
            dir_box.grid(row=row, column=1, columnspan=2, sticky="w", pady=(8, 4))
            for _key, label, path, mtime in builds:
                mtime_str = time.strftime("%Y-%m-%d %H:%M", time.localtime(mtime))
                ttk.Radiobutton(
                    dir_box,
                    text="%s  [%s]" % (label, mtime_str),
                    value=str(path),
                    variable=target_dir_var,
                ).pack(anchor="w", pady=2)

            row += 1
            ttk.Checkbutton(
                container,
                text="上传前执行后处理（注入云初始化、同步 tabBar、清理忽略资源）",
                variable=post_process_var,
            ).grid(row=row, column=0, columnspan=3, sticky="w", pady=(4, 4))

        row += 1
        ttk.Label(
            container,
            text="上传成功后将直接进入微信公众平台「版本管理 → 开发版本」，无需打开微信开发者工具。",
            foreground="#666666",
        ).grid(row=row, column=0, columnspan=3, sticky="w", pady=(6, 12))

        row += 1
        btn_row = ttk.Frame(container)
        btn_row.grid(row=row, column=0, columnspan=3, sticky="e")

        def submit():
            version = version_var.get().strip()
            desc = desc_var.get().strip()
            key_path = key_var.get().strip()
            robot = robot_var.get().strip()
            target_dir = target_dir_var.get().strip()

            if not version:
                messagebox.showerror("错误", "请输入版本号。", parent=dialog)
                return
            if not key_path or not Path(key_path).is_file():
                messagebox.showerror("错误", "请选择有效的微信小程序上传密钥 (.key)。", parent=dialog)
                return
            if not robot.isdigit() or not (1 <= int(robot) <= 30):
                messagebox.showerror("错误", "CI 机器人编号需为 1-30 的整数。", parent=dialog)
                return
            if not build_first and (not target_dir or not (Path(target_dir) / "app.json").is_file()):
                messagebox.showerror("错误", "所选构建目录无效（缺少 app.json）。", parent=dialog)
                return

            run_post = bool(post_process_var.get()) and not build_first
            dialog.destroy()

            label = "构建并上传微信小程序" if build_first else "上传微信小程序"

            def worker():
                node = self._which("node.exe")
                code = 0
                if build_first:
                    npm = self._which("npm.cmd")
                    code = self._exec([npm, "run", "build:mp-weixin"])
                elif run_post:
                    code = self._exec([node, MP_POST_SCRIPT])

                if code == 0:
                    cmd = [
                        node,
                        MP_UPLOAD_SCRIPT,
                        "--project-path",
                        str(MP_BUILD_CLI_DIR) if build_first else target_dir,
                        "--key",
                        key_path,
                        "--version",
                        version,
                        "--robot",
                        robot,
                    ]
                    if desc:
                        cmd.extend(["--desc", desc])
                    code = self._exec(cmd)
                self.queue.put(("done", code, label))

            self._start_worker(label, worker)

        ttk.Button(btn_row, text="取消", command=dialog.destroy).pack(side="right", padx=(8, 0))
        ttk.Button(
            btn_row,
            text="开始构建并上传" if build_first else "开始上传",
            command=submit,
        ).pack(side="right")

        desc_entry.focus_set()
        desc_entry.select_range(0, "end")

    def on_switch_android_privacy(self, profile):
        if self.busy:
            return

        label = "切换 Android 打包模式"

        def worker():
            npm = self._which("npm.cmd")
            code = self._exec([npm, "run", "app:privacy:%s" % profile])
            self.queue.put(("done", code, label))

        self._start_worker(label, worker)

    def on_build_ios_widget(self, profile):
        if self.busy:
            return
        if not IOS_WIDGET_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 scripts/deploy/build-ios-widget.py")
            return

        is_dev = profile == "dev"
        label = "iOS 小组件（开发包）构建" if is_dev else "iOS 小组件（发行包）构建"
        profile_desc = (
            "开发包（Development，供 HBuilderX 自定义调试基座 / 真机调试使用）"
            if is_dev
            else "发行包（Distribution，供 HBuilderX 正式上架包使用）"
        )
        if not messagebox.askyesno(
            "确认" + label,
            "将自动执行以下全流程：\n"
            "1. 检查本地未推送提交并自动 git push\n"
            "2. 触发 GitHub Actions (macos-latest) 编译并签名%s\n"
            "3. 等待编译完成并自动下载产物覆盖到本地项目\n\n"
            "继续吗？" % profile_desc,
        ):
            return

        def worker():
            code = self._exec(
                [PYTHON_EXE, IOS_WIDGET_SCRIPT, "--profile", profile, "--sign-mode", "signed"]
            )
            self.queue.put(("done", code, label))

        self._start_worker(label, worker)

    def on_configure_ios_widget_secrets(self):
        if self.busy:
            return
        if not IOS_WIDGET_SCRIPT.is_file():
            messagebox.showerror("错误", "找不到 scripts/deploy/build-ios-widget.py")
            return

        dialog = tk.Toplevel(self.root)
        dialog.title("配置 iOS 小组件签名 Secrets")
        dialog.transient(self.root)
        dialog.grab_set()
        dialog.resizable(False, False)

        container = ttk.Frame(dialog, padding=14)
        container.pack(fill="both", expand=True)

        profile_var = tk.StringVar(value="dev")
        p12_var = tk.StringVar()
        prof_var = tk.StringVar()
        pwd_var = tk.StringVar()

        def prefill_paths(*_args):
            if not DEFAULT_IOS_CERT_DIR.is_dir():
                return
            if profile_var.get() == "dev":
                p12_default = DEFAULT_IOS_CERT_DIR / "ios.p12"
                prof_default = (
                    DEFAULT_IOS_CERT_DIR / "PoemWidget_devmobileprovision.mobileprovision"
                )
            else:
                p12_default = DEFAULT_IOS_CERT_DIR / "dist.p12"
                prof_default = (
                    DEFAULT_IOS_CERT_DIR / "PoemWidget_distmobileprovision.mobileprovision"
                )
            p12_var.set(str(p12_default) if p12_default.is_file() else "")
            prof_var.set(str(prof_default) if prof_default.is_file() else "")
            pwd_file = DEFAULT_IOS_CERT_DIR / "p12_password.txt"
            if not pwd_var.get() and pwd_file.is_file():
                try:
                    pwd_var.set(pwd_file.read_text(encoding="utf-8").strip())
                except OSError:
                    pass

        ttk.Label(container, text="目标包类型：").grid(row=0, column=0, sticky="w", pady=(0, 8))
        radio_row = ttk.Frame(container)
        radio_row.grid(row=0, column=1, columnspan=2, sticky="w", pady=(0, 8))
        ttk.Radiobutton(
            radio_row,
            text="开发包 (dev)",
            value="dev",
            variable=profile_var,
            command=prefill_paths,
        ).pack(side="left", padx=(0, 14))
        ttk.Radiobutton(
            radio_row,
            text="发行包 (release)",
            value="release",
            variable=profile_var,
            command=prefill_paths,
        ).pack(side="left")

        ttk.Label(container, text=".p12 证书：").grid(row=1, column=0, sticky="w", pady=4)
        ttk.Entry(container, textvariable=p12_var, width=54).grid(row=1, column=1, padx=(0, 6), pady=4)

        def browse_p12():
            initial = str(DEFAULT_IOS_CERT_DIR) if DEFAULT_IOS_CERT_DIR.is_dir() else str(BASE)
            chosen = filedialog.askopenfilename(
                parent=dialog,
                title="选择 .p12 证书",
                initialdir=initial,
                filetypes=[("PKCS#12 证书", "*.p12"), ("所有文件", "*.*")],
            )
            if chosen:
                p12_var.set(chosen)

        ttk.Button(container, text="浏览...", command=browse_p12).grid(row=1, column=2, pady=4)

        ttk.Label(container, text="描述文件：").grid(row=2, column=0, sticky="w", pady=4)
        ttk.Entry(container, textvariable=prof_var, width=54).grid(row=2, column=1, padx=(0, 6), pady=4)

        def browse_prof():
            initial = str(DEFAULT_IOS_CERT_DIR) if DEFAULT_IOS_CERT_DIR.is_dir() else str(BASE)
            chosen = filedialog.askopenfilename(
                parent=dialog,
                title="选择小组件 .mobileprovision 描述文件",
                initialdir=initial,
                filetypes=[("描述文件", "*.mobileprovision"), ("所有文件", "*.*")],
            )
            if chosen:
                prof_var.set(chosen)

        ttk.Button(container, text="浏览...", command=browse_prof).grid(row=2, column=2, pady=4)

        ttk.Label(container, text=".p12 密码：").grid(row=3, column=0, sticky="w", pady=4)
        pwd_entry = ttk.Entry(container, textvariable=pwd_var, width=54, show="*")
        pwd_entry.grid(row=3, column=1, columnspan=2, sticky="we", pady=4)

        ttk.Label(
            container,
            text="密码与证书仅通过 gh secret set 直接写入 GitHub Secrets，不会保存到仓库。",
            foreground="#666666",
        ).grid(row=4, column=0, columnspan=3, sticky="w", pady=(6, 12))

        btn_row = ttk.Frame(container)
        btn_row.grid(row=5, column=0, columnspan=3, sticky="e")

        def submit():
            profile = profile_var.get()
            p12_path = p12_var.get().strip()
            prof_path = prof_var.get().strip()
            password = pwd_var.get()
            if not p12_path or not Path(p12_path).is_file():
                messagebox.showerror("错误", "请选择有效的 .p12 证书文件。", parent=dialog)
                return
            if not prof_path or not Path(prof_path).is_file():
                messagebox.showerror("错误", "请选择有效的 .mobileprovision 描述文件。", parent=dialog)
                return
            if not password:
                messagebox.showerror("错误", "请输入 .p12 证书密码。", parent=dialog)
                return
            dialog.destroy()

            label = "上传 iOS 小组件（%s）签名 Secrets" % ("开发包" if profile == "dev" else "发行包")

            def worker():
                code = self._exec(
                    [
                        PYTHON_EXE,
                        IOS_WIDGET_SCRIPT,
                        "--set-secrets",
                        "--profile",
                        profile,
                        "--p12",
                        p12_path,
                        "--profile-file",
                        prof_path,
                    ],
                    stdin_text=password,
                )
                self.queue.put(("done", code, label))

            self._start_worker(label, worker)

        ttk.Button(btn_row, text="取消", command=dialog.destroy).pack(side="right", padx=(8, 0))
        ttk.Button(btn_row, text="上传到 GitHub Secrets", command=submit).pack(side="right")

        prefill_paths()
        pwd_entry.focus_set()

    def clear_log(self):
        self.log_text.configure(state="normal")
        self.log_text.delete("1.0", "end")
        self.log_text.configure(state="disabled")

    def open_project(self):
        try:
            os.startfile(str(BASE))
        except Exception as exc:
            messagebox.showerror("错误", "无法打开目录：%s" % exc)


def main():
    try:
        from ctypes import windll

        windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass

    root = tk.Tk()
    app = DeployTool(root)

    if "--self-test" in sys.argv:
        root.withdraw()
        root.update()
        print("APK_INFO:", app.apk_info.get())
        print("MP_STATUS:", app.mp_status.get())
        print("IOS_WIDGET_STATUS:", app.ios_widget_status.get())
        print("SELF_TEST_OK")
        root.destroy()
        return

    root.mainloop()


if __name__ == "__main__":
    main()
