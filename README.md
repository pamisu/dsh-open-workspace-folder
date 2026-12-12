# dsh-open-workspace-folder

在 DSH Web 的**左侧栏**加「在文件管理器中打开工作区文件夹」。WSL 下点开的是 **Windows 资源管理器**
（`wslpath -w` → `explorer.exe`），不是 WSL 里通常并不存在的 Linux `xdg-open`。

## 入口：左侧栏「工作区」分组行

鼠标移到某个**工作区标题行**（文件夹名那一行）上，动作条里会出现 📂，
点它在文件管理器里打开该工作区的目录。

### 为什么用 DOM 注入而不是 slot

`ui-workspace` 的工作区分组行（`ProjectRowItem`）只渲染写死的「…」菜单和「＋新会话」，
slot 注册表里**只有会话行**的 `sidebar.workspaces.session.row.action`，
没有任何 workspace 行级别的 action slot（`grep 'key: "sidebar' ` 可复核）。

所以插件用一个隐形组件挂在 `sidebar.footer.action` 上，把按钮插进
`[data-row-key^="workspace:"]` 行的动作条；行 key 就是 `workspaceId`，
目录来自 `useWorkspaces` 的 `workspaceId → path` 映射。React 重渲染抹掉按钮时，
`MutationObserver` 会在下一帧补回来；卸载时全部清掉。

## 目录

```
package.json        dsh.bundle.patch + dsh.client（platform: web）
cordis.patch.yml    bundle 补丁：插入 open-workspace-folder 条目
lib/index.js        host：POST /open-workspace-folder/open { path }
lib/client.js       browser：隐形注入组件 + DOM 按钮（__ModuleLoader__ 形态，无需构建）
```

## 安装

```sh
# 1. 放进 profile 的 plugins 目录
cp -r dsh-open-workspace-folder ~/.dsh/profiles/web/plugins/

# 2. 登记为 bundle（bundle 补丁会自己插入插件条目）
#    ~/.dsh/profiles/web/package.json
#      dependencies["dsh-open-workspace-folder"] = "link:<上面的绝对路径>"
#      dsh.profile.bundles 追加 "dsh-open-workspace-folder"

# 3. 装依赖
dsh plugin --profile web install

# 4. 重启 dsh web（客户端与 host 两半都在启动时装配）
```

## 打开逻辑（host）

| 平台 | 命令 |
| --- | --- |
| WSL | `wslpath -w <dir>` → `explorer.exe <windows path>`；`wslpath` 缺失时退到 `wslview <dir>` |
| Windows | `explorer.exe <dir>` |
| macOS | `open <dir>` |
| 其他 Linux | `xdg-open` / `gio open` / `nautilus` / `dolphin` / `thunar` 依次尝试 |

成功判据是**进程起来了**，不是退出码：`explorer.exe` 把请求交给已有实例时经常返回 1，
按退出码判断会误报失败。

## 接口

```http
POST /open-workspace-folder/open
content-type: application/json

{ "path": "/home/pms/program/foo" }
```

- `200 {"ok":true,"opened":"explorer","path":...}`
- `400 path-must-be-absolute`（必须是绝对路径）
- `404 directory-not-found`（目录不存在）
- `405 method-not-allowed`
- `502 launch-failed`（记录 `error`）

## 卸载

```sh
dsh plugin --profile web remove dsh-open-workspace-folder
rm -rf ~/.dsh/profiles/web/plugins/dsh-open-workspace-folder
```

同时把 `package.json` 里 `dependencies` 与 `dsh.profile.bundles` 的对应行删掉，重启。
