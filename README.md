# ClipboardSync Windows 客户端

ClipboardSync 是一个 Windows 剪切板同步客户端，可将本机剪切板内容同步到云端，也可以从云端获取剪切板内容写入本机。适合在 Windows 电脑、Android 手机等多设备之间同步文本和图片剪切板。
需要配合使用项目：
服务器端https://github.com/zhaoruoxicat/PHPclipboard
安卓版（可选）https://github.com/zhaoruoxicat/Clipboard-Android 

## 功能特性

- 支持 Windows 文本剪切板同步到云端
- 支持 Windows 图片剪切板同步到云端
- 支持从云端获取文本剪切板并写入本机
- 支持从云端获取图片剪切板并写入本机
- 支持自动监听本机剪切板变化并上传
- 支持按设定频率自动获取云剪切板
- 支持手动上传本机剪切板到云端
- 支持手动获取云剪切板写入本机
- 支持系统托盘常驻运行
- 支持托盘右键菜单快捷操作
- 支持图形化设置服务器地址和 API Token
- 支持配置云剪切板获取频率
- 支持不使用代理、手动代理、系统代理三种网络模式
- 支持开机自动启动
- 支持浏览器打开服务器管理页面

## 下载安装

用户无需搭建 Node.js 开发环境，直接下载已经打包好的 Windows 安装包即可使用。

安装包文件示例：

```text
ClipboardSync-1.0.0-x64.exe
```

安装完成后，程序会在 Windows 任务栏托盘区常驻运行。

如果托盘图标没有显示，请点击任务栏右下角的“隐藏的图标”区域查看。

## 使用前准备

本客户端需要配合剪切板同步服务端使用。你需要准备：

- 服务端地址，例如：

```text
https://your-domain.com
```

- API Token，例如：

```text
your-api-token
```

客户端会通过以下接口与服务端通信：

```text
/api_set_clipboard.php
/api_get_clipboard.php
```

服务器端配置完成后，在 Windows 客户端里填写服务器地址和 API Token 即可使用。

## 快速使用

1. 安装并启动 ClipboardSync Windows 客户端。
2. 在任务栏托盘区找到 ClipboardSync 图标。
3. 左键点击图标，或右键选择“设置”。
4. 填写服务器地址和 API Token。
5. 根据需要设置云剪切板获取频率。
6. 点击“保存设置”。
7. 复制文本或图片后，客户端即可自动同步。

## 托盘菜单

右键托盘图标可以看到快捷菜单：

- 本机剪切板同步到云
- 获取云剪切板写入本机
- 退出
- 设置
- 打开

其中“打开”会使用默认浏览器打开你配置的服务器地址，方便进入服务端网页管理剪切板内容。

## 代理设置

如果你的网络无法直接访问服务器，可以在设置中选择代理模式：

- 不使用代理
- 手动设置代理服务器
- 使用系统代理

手动代理示例：

```text
http://127.0.0.1:7890
```

如果浏览器可以访问服务器，但客户端连接失败，通常可以尝试配置手动代理。

## 开机自启

设置界面中可以开启“开机自动启动”。开启后，Windows 登录时会自动启动 ClipboardSync 客户端并常驻托盘。

## 配置文件位置

客户端配置文件默认保存在：

```text
%APPDATA%\ClipboardSync\config.json
```

一般用户不需要手动修改该文件，推荐通过设置界面管理配置。

## 支持的剪切板类型

当前支持：

- 文本
- 图片

图片同步会以 PNG/base64 格式与服务端交互。

## 技术方案

本项目使用以下技术开发：

- Node.js
- Electron
- Electron Tray 托盘能力
- Electron Clipboard 剪切板能力
- Undici HTTP 客户端
- Electron Builder 打包 Windows 安装包

客户端通过 Electron 实现 Windows 桌面托盘程序和设置窗口，通过 HTTP 接口与剪切板同步服务端通信。

## 开发运行

如果你希望从源码运行：

```powershell
npm install
npm start
```

语法检查：

```powershell
npm run check
```

打包 Windows 安装包：

```powershell
npm run dist
```

打包后的安装包位于：

```text
release\ClipboardSync-1.0.0-x64.exe
```

## 注意事项

- 首次使用需要填写服务器地址和 API Token。
- 如果无法同步，请先在设置中点击“测试连接”。
- 如果网络不可达，请检查代理设置或服务器配置。
- Windows 可能会提示安装包“未知发布者”，这是因为安装包未进行代码签名。
