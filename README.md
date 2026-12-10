# Folia

Folia 是一款面向手机的本地音乐播放器。曲库支持拼贴封面墙和透视杂志墙，播放舞台提供五种逐字歌词编排。项目含三首原创合成氛围音轨、逐词双语歌词和本地封面。演示音轨包含合成器、鼓组和经过声码器处理的英文人声，双语歌词使用与合成人声相同的逐词时间表。

## 本地启动

使用 Node.js 22.12 或更新版本，在本目录执行：

```sh
npm install
npm run dev
```

在电脑浏览器打开终端显示的 Local 地址。同一局域网内的手机可以访问 Network 地址。开发服务器用于即时预览。生产构建与离线安装使用以下命令：

```sh
npm run build
npm run preview -- --port 4173
```

生产文件在 `dist/`。将目录内容原样部署至 HTTPS 站点根目录，保留 `sw.js`、清单、图标、音频和字体的原始路径。每次发布后应让浏览器重新验证 `index.html` 和 `sw.js`。

## 导入音乐、歌词和视频

1. 从曲库的导入入口选择文件或文件夹。支持 MP3、FLAC、M4A、OGG、WAV，可多选。导入提取标题、艺人、专辑和内嵌封面。具体编码的解码能力由设备上的浏览器或 Android System WebView 提供。
2. 将歌词与音频放在同一目录，并保持文件主名相同，例如 `Afterglow.flac` 和 `Afterglow.lrc`。选择文件时应同时选中歌词。文件夹导入保留子目录结构。Android APK 使用系统目录选择器读取授权文件夹，PWA 使用浏览器的目录输入框。
3. 支持 LRC、增强 LRC、TTML 和 YRC。已有曲目也可以从舞台的媒体设置单独绑定歌词。普通 LRC 用行时间戳定位；增强 LRC 内的尖括号时间戳指向每个词的开始时刻。例如：

   ```text
   [00:04.00]<00:04.00>Light <00:04.80>returns
   [00:04.00]微光重现
   [00:08.00]<00:08.00>Stay <00:08.50>awhile
   [00:08.00]再停留片刻
   ```

4. 在舞台媒体设置选择 MP4 或 WebM，设为当前曲目或全局背景。优先播放曲目专属视频，其次播放全局视频。视频静音循环。两个位置都没有视频时，舞台会根据封面绘制动态背景。
5. 曲库及导入的媒体保存在当前站点的 IndexedDB 中，重开时会恢复。站点地址、PWA 与原生应用各自管理存储。清除站点数据或卸载应用会移除相应曲库，建议保留原始音乐文件。

## 舞台操作

- 点击曲库封面或舞台入口，进入当前曲目的全屏歌词。单击舞台显示或收起控制层，双击切换播放状态。播放中可以左右滑动切歌，下拉返回曲库。
- 控制层支持拖动进度、切歌、五种歌词模式切换、显示译文与按 0.1 秒微调歌词对齐。三秒无操作后收起控制层。纯粹欣赏模式会保留背景、曲目信息、封面与底部指示条。
- 五种模式分别是流光逐字、横向几何流线、建筑遮罩与时计、星轨景深和聊天气泡。旋转屏幕可切换横屏布局。浏览器是否允许锁定方向取决于全屏状态和系统设置。
- 浏览器通过 Media Session API 接入系统媒体面板。Android APK 使用原生 MediaSession 与 mediaPlayback 前台服务。开始播放后，通知栏和锁屏可显示曲名、艺人、封面以及系统支持的播控；切歌、暂停、继续和定位会控制同一个网页音频元素。暂停会保留可恢复的媒体卡片，停止、移除应用任务或关闭播放容器会释放会话。Android 13 及以上的媒体会话通知适用系统媒体豁免，无需另行授权普通通知。系统省电策略和厂商的后台限制仍会影响锁屏及后台行为。

## 在手机安装 PWA

使用 Android Chrome 打开已部署的 HTTPS 地址，等待首屏资源缓存完毕，在浏览器菜单内选择“安装应用”或“添加到主屏幕”。iOS Safari 可通过“分享 → 添加到主屏幕”安装。通过主屏幕图标启动后，内置音轨和曲库界面支持离线使用，已导入的音视频从设备存储读取。

本机 `localhost` 可以调试 Service Worker。手机通过普通局域网 HTTP 地址访问时，仅能预览播放器；安装和离线缓存需要受信任的 HTTPS。部署更新时联网重新打开应用以取得新的资源。

## Android APK

本工程已包含 Capacitor 原生容器 `android/`。安装 **JDK 21** 和 Android Studio，并通过 SDK Manager 安装 **Android SDK Platform 35**、**Build-Tools 35.0.0** 和 Platform-Tools。使用 Android Studio 的 SDK 设置，或将 `ANDROID_HOME` 指向实际的 SDK 目录。

在项目根目录执行以下命令：

```sh
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
```

Windows 使用 `gradlew.bat assembleDebug`。生成的调试安装包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。连接已启用 USB 调试的 Android 设备后，从项目根目录可运行：

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

也可从根目录执行 `npm run android:open` 在 Android Studio 中构建和运行。修改网页资源后重新执行 `npm run android:sync`，它会重建 `dist` 并同步资源及插件。调试 APK 适合安装验证，商店发行需使用自己的签名密钥构建 release 版本。

### GitHub Actions

将本工程作为仓库根目录提交到 GitHub，在 **Actions → Build Android APK → Run workflow** 手动构建，或推送形如 `v1.0.0` 的版本标签触发。工作流执行依赖安装、Web 构建、Capacitor 同步和 Gradle 编译，完成后可下载名为 `folia-debug-apk` 的 artifact。

## 项目组成

| 路径 | 用途 |
| --- | --- |
| `src/` | React、TypeScript 曲库和播放控制 |
| `src/library/` | 音乐元数据、IndexedDB、歌词解析和演示数据 |
| `src/stage/` | Canvas 2D 歌词舞台与手势 |
| `public/audio/`、`public/art/` | 随应用分发的音频和封面 |
| `worker/sw.js` | 离线预缓存及音频字节范围请求 |
| `capacitor.config.ts`、`android/` | Android 容器及 Gradle Wrapper |
| `.github/workflows/android.yml` | 调试 APK 构建模板 |

视觉参考来自 [Folia Major](https://github.com/chthollyphile/folia-major) 和[参考演示](https://x.com/hezhen_6/status/2128511221737603244)。本工程为独立实现。

## 验证范围

已在 Chromium 的 390×844、412×915 与 844×390 三组视口检查封面墙、五种歌词模式、手势、44×44 像素触区、导入和刷新恢复。离线测试覆盖三首演示音轨的读取与进度跳转。文件夹测试覆盖不同子目录内同名音轨各自匹配歌词。

在 390×844、DPR 2 的 Chromium 生产构建抽测中，五种模式的帧间隔中位数均约 16.7ms。实际设备帧率与芯片、系统 WebView 版本及视频解码负载有关。APK 已验证 Gradle 构建与签名，锁屏通知样式、后台存活时间和低端 Android 设备帧率需要以真机结果为准。
