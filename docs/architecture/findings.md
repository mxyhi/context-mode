# Context Mode 分支验证记录

2026-12-22，基线 `mksglu/context-mode@9633fbc6`，正式版 `v2.2.23`。

- 使用上游的 `HTTP_PROXY`、`HTTPS_PROXY` 和 `NO_PROXY` 匹配逻辑。旧分支 `fetch-proxy-support` 额外支持 HTTPS 回退到 `HTTP_PROXY` 和 `NO_PROXY=*:端口`，需要这两种行为的环境不能直接当作等价升级。
- `jq` 只做静态判断，不执行程序。固定字段不代表固定字节数。逗号比管道优先，`.a,.b | .c,.d` 会产生四个结果，分组写成 `[.id, (.data | {status,version})]` 更明确。
- `curl` 的 `-I` 与 `-X HEAD` 不等价。选项值里的 `I` 不是请求头探测；多 URL、URL 范围、详细跟踪不能视作小输出。用户的显式拒绝规则优先。

## 复测

Node 24.22.3 下运行 `node --test tests/0008-enforcement.test.mjs tests/0018-contracts.test.mjs`。
全量用 `node --test 'tests/**/*.test.mjs'`。有代理时仅对测试进程追加
`NO_PROXY="${NO_PROXY},docs.parity.test" no_proxy="${no_proxy},docs.parity.test"`，否则本地模拟域名可能返回 502。
性能项 `recall/rank-deadline measure` 可用 `--test-concurrency=1 --test-name-pattern='recall/rank-deadline measure'` 单跑。
`tests/0020-fire-hook-config.test.mjs` 中 Kiro V3 加载测试在未修改的上游和本分支均未等到 `hooks.reload.loaded`，本次环境为 kiro-cli 2.24.1，未确定根因。

## 构建

Codex 和 Claude Code 的 marketplace 均指向 `plugins/claude-code`。先提交源码，确认该目录没有本地改动，再从仓库根目录生成成品。第二条命令会重建插件目录。

```sh
node build/build.mjs --out release-out --version 2.2.23 --sha "$(git rev-parse HEAD)"
node build/main-tree.mjs --pkg release-out --repo . --version 2.2.23
node --test e2e/cases/GP3-hooks.e2e.mjs
(cd plugins/claude-code && shasum -a 256 -c SHA256SUMS)
```

验证时向 `node plugins/claude-code/hook.mjs --agent codex` 的标准输入发送 `PreToolUse` 事件，检查 `Bash` 的 `tool_input.command`。
同时用临时 HOME 和 `--agent claude-code` 验证 `permissions.deny`。生成成品不会自动更新已安装的插件。
