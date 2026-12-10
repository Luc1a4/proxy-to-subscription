# 一键生成订阅 / Proxy to Subscription

> 粘贴各种格式的 ISP / HTTP / SOCKS5 代理信息，一键生成电脑端和手机端主流代理客户端的导入方式（协议一键拉起、本地订阅、离线配置文件、剪贴板链接、离线二维码）。
>
> Paste proxy details in almost any format and get import links, local subscriptions, offline config files and QR codes for the common desktop and mobile proxy clients.

> [!WARNING]
> 仅限个人学习、研究和个人使用。使用前请阅读 [免责声明](DISCLAIMER.md)。
> For personal study, research and personal use only. Please read the [Disclaimer](DISCLAIMER.md) first.

## 功能 / Features

- 识别多种输入格式（`ip:port:user:pass`、URI、Base64、JSON、Clash YAML 等，可混合粘贴）/ many input formats
- 生成 Clash、sing-box、v2rayN、Shadowrocket、Surge、Loon、Quantumult X、Surfboard、Hiddify 等客户端的导入方式 / outputs for many clients
- 纯离线模式（直接打开 `index.html`）和本地服务模式（`server.py`，默认只监听 127.0.0.1）/ offline mode and local server mode

## 运行环境 / Requirements

- 浏览器（纯离线模式）/ a browser for offline mode
- Python 3.8+（本地服务模式，只用标准库）；`Install First.bat` 缺失时自动安装 Python 3.12 / Python 3.8+ (standard library only) for server mode
- Node.js（可选，仅运行 `test_parser.js` 自测）/ optional, only for the self-test

## 安装 / Installation

1. 克隆或下载本仓库到一个固定文件夹。/ Clone or download into a fixed folder.
2. 双击 `Install First.bat`：确认或安装 Python 3，并在桌面创建「一键生成订阅」快捷方式。/ Double-click `Install First.bat`.

### 静默安装 / 命令行 (Silent install / CLI)

无人值守运行安装（不弹出窗口），退出码 `0` 表示成功 / Unattended install without a window; exit code `0` means success:

```powershell
$p = Start-Process -FilePath $env:ComSpec -ArgumentList '/c','"Install First.bat"' -WorkingDirectory (Get-Location) -WindowStyle Hidden -Wait -PassThru
$p.ExitCode
Get-Content -Encoding UTF8 .\install-result.txt
```

设置环境变量 `INSTALL_FIRST_QUIET=1` 时，安装失败也不弹提示框。/ With `INSTALL_FIRST_QUIET=1`, no error popup is shown if the install fails.

启动本地服务但不自动打开浏览器 / Start the local server without opening a browser：

```bat
python server.py --no-browser
```

- `--lan-admin`：允许非本机打开管理页面 / allow other machines to open the admin page.
- `--public-url` 也可以用环境变量 `PUBLIC_URL` 设置 / `--public-url` can also be set with the `PUBLIC_URL` environment variable.

## 使用 / Usage

1. **纯离线模式（免启动程序）**  
   直接双击打开 `index.html` 即可在浏览器里离线使用，支持全部客户端的配置文件下载、节点复制与手机离线扫码。
2. **本地服务模式（支持电脑端协议一键导入 + 订阅管理）**  
   双击 `一键生成订阅.bat`（或运行 `python server.py`），浏览器会自动打开 `http://127.0.0.1:8866/`。  
   默认仅监听本机 `127.0.0.1`，**不会触发 Windows 防火墙弹窗**。

- 参数 / options：`--port 8866`、`--host 0.0.0.0`（局域网扫码）、`--public-url`
- 自测 / Self-test：`node test_parser.js`

### 支持的主流软件

#### 💻 电脑端（Windows / macOS / Linux）
- **Clash 系列**（Clash Verge Rev / Mihomo Party / FlClash / Clash Nyanpasu / ClashX Meta）：`clash://` 一键导入、订阅链接、下载 `.yaml`
- **v2rayN**：复制明文节点链接（`Ctrl+V` 直接批量导入）、Base64 通用订阅链接、下载 `.txt`
- **sing-box 生态**（SFM / GUI.for.SingBox / NekoBox / Throne）：`sing-box://` 一键导入、订阅链接、下载 `.json`（兼容 sing-box 1.11 / 1.12+）
- **Hiddify / Karing**：`hiddify://` / `karing://` 一键导入、订阅链接、剪贴板导入
- **macOS 客户端**（Surge / Stash / Loon / Quantumult X）：对应 URL Scheme 一键导入、下载 `.conf` / `.yaml` / `.txt`、复制 `[Proxy]` / `[server_local]` 节点行

#### 📱 手机端（iOS / Android）
- **完全不依赖电脑的离线方式**（无需同一 WiFi、无需后台常驻）：
  - **Shadowrocket（小火箭，iOS）**：单节点二维码 + 批量合并二维码 + 复制全部链接
  - **v2rayNG / NekoBox / Matsuri（Android）**：通用标准单节点/批量二维码 + 复制明文链接（剪贴板导入）+ 下载 `.txt` / `.json`
  - **Quantumult X（圈X，iOS）**：复制 `[server_local]` 节点行 + 节点文本二维码 + 下载 `.txt`
  - **Surge / Loon（iOS）**：下载 `.conf`（隔空投送/文件导入）+ 复制 `[Proxy]` 节点行
  - **Stash / Egern（iOS）& Clash Meta for Android (CMFA) / FlClash（Android）**：下载 Clash `.yaml` + 复制 YAML
  - **sing-box（SFI / SFA，iOS / Android）**：下载 `.json` + 复制 JSON
  - **Surfboard（Android）**：下载 Surge 兼容 `.conf` + 复制配置
  - **Hiddify / Karing（iOS / Android）**：通用标准二维码 + 复制明文链接 + 下载 `.yaml`
- **局域网 / 公网在线扫码一键导入**：
  - 使用 `python server.py --host 0.0.0.0`（同一 WiFi）或 `--public-url https://你的域名` 启动后，手机端每个软件卡片自动解锁「📷 订阅二维码」，扫码即可拉起对应 App 添加在线订阅。

### 订阅接口列表（本地服务模式）
保存订阅后，自动开放以下端点：
- `/sub/<token>/clash` — Clash / Stash / Egern / CMFA / FlClash (`.yaml`)
- `/sub/<token>/singbox` — sing-box SFI / SFA / SFM (`.json`)
- `/sub/<token>/base64` — v2rayN / v2rayNG / NekoBox 通用 Base64 订阅
- `/sub/<token>/plain` — 标准明文 URI 列表
- `/sub/<token>/sr` — Shadowrocket 订阅
- `/sub/<token>/surge` — Surge 托管配置（自动带 `#!MANAGED-CONFIG`）
- `/sub/<token>/surfboard` — Surfboard 托管配置（自动带 `#!MANAGED-CONFIG`）
- `/sub/<token>/loon` — Loon 完整 `.conf` 配置
- `/sub/<token>/loon-nodes` — Loon 远程节点列表
- `/sub/<token>/quanx` — Quantumult X 远程节点列表

### 支持识别的输入格式（可混合粘贴）
- `1.2.3.4:8080`、`1.2.3.4:8080:user:pass`、`user:pass:1.2.3.4:8080`
- `user:pass@1.2.3.4:8080`、`1.2.3.4:8080@user:pass`
- 空格 / Tab / 逗号 / `|` / `;` 分隔（多余文字自动作为节点备注）
- `http://`、`https://`、`socks5://`、`socks5h://`、`socks://`（支持 Base64 编码的 URI）
- 域名主机（如 `gate.provider.com:7777:user-zone-us:pass`）和 IPv6
- `IP: ... 端口: ... 用户名: ... 密码: ...` 等键值对文本
- 整段 Base64 订阅内容 / JSON / sing-box JSON / Clash YAML `proxies:` 片段

## 使用前设置 / Before you start

没有必须预先填写的设置。/ Nothing has to be set in advance.

- **代理信息**：使用时直接粘贴到页面的输入框里，支持的写法见上文「支持识别的输入格式」。/ **Proxy details**: paste them into the input box on the page when you use it; supported formats are listed under “支持识别的输入格式” above.
- **保存的订阅**：本地服务模式下保存的订阅只保存在本机程序目录的 `data/subs.json`。/ **Saved subscriptions**: in local server mode, saved subscriptions are kept locally in `data/subs.json` in the program folder.

## 目录结构 / Project structure

```text
.
├── Install First.bat       一键安装环境 / one-click installer
├── 一键生成订阅.bat         启动程序 / launcher
├── server.py               本地服务 / local server
├── index.html              页面 / web UI
├── static/parser.js        解析与格式生成 / parser & generators
├── static/qrcode.min.js    二维码库（第三方）/ QR code library (third-party)
├── test_parser.js          自测 / self-test
├── scripts/Deploy.ps1      安装脚本 / installer helper
├── README.md  LICENSE  DISCLAIMER.md  THIRD_PARTY.md
```

## 免责声明 / Disclaimer

本项目仅供个人学习、研究和个人使用，不得用于商业用途或任何违法用途。

- 本项目按“原样”提供，不提供任何明示或默示的担保，包括但不限于适销性、特定用途适用性和不侵权的担保。
- 使用者自行承担使用本项目产生的一切后果和风险（包括数据丢失、设备异常、账号或服务受限等），作者和贡献者不承担任何责任。
- 使用者应遵守所在地的法律法规，以及本项目涉及的第三方软件、网站、设备和服务的使用条款。
- 本项目与文中提到的任何公司、产品或服务均无关联，也未获得其认可；相关商标归各自所有者所有。
- 下载、复制、运行或修改本项目，即表示你已阅读并同意本声明。

This project is for personal study, research and personal use only. It must not be used commercially or for any unlawful purpose.

- The project is provided "AS IS", without warranty of any kind, express or implied, including but not limited to merchantability, fitness for a particular purpose and non-infringement.
- You use it entirely at your own risk (including data loss, device problems, or restrictions on accounts or services). The authors and contributors accept no liability.
- You must comply with the laws where you live and with the terms of every third-party software, website, device and service this project touches.
- This project is not affiliated with or endorsed by any company, product or service it mentions; all trademarks belong to their owners.
- By downloading, copying, running or modifying this project you confirm that you have read and accept this disclaimer.

完整内容见 / Full text: [DISCLAIMER.md](DISCLAIMER.md)

## 第三方开源声明与致谢 / Third-party notices & acknowledgements

二维码生成使用 Kazuhiko Arase 的 QR Code Generator（MIT）。感谢各代理客户端项目公开的导入格式文档。/ QR codes are generated with Kazuhiko Arase's QR Code Generator (MIT). Thanks to the proxy-client projects for documenting their import formats.

详细清单、来源和许可证见 / Details, sources and licenses: [THIRD_PARTY.md](THIRD_PARTY.md)

## 许可证 / License

本项目自有代码以 [MIT License](LICENSE) 发布；第三方组件遵循各自的许可证。
The project's own code is released under the [MIT License](LICENSE); third-party components keep their own licenses.
