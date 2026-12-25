import { PluginConfig } from './plugin-settings/remote-config.js';
import { schema } from './config.js';
import { StatusCenter } from './status-center.js';
import { createStatusRouteHandler } from './route-handler.js';

export const inject = ['webServer', 'credentials', 'connection', 'dshHomePath'];
const messages = { auth: '账户认证已失效，请在 DSH 账户或凭证设置中更新。', unconfigured: '尚未配置对应账户。', 'invalid-response': '账户接口返回了无法识别的数据。', timeout: '查询超时，请稍后再试。', disabled: '额度查询已关闭。', 'read-failed': '额度服务暂时不可用，请稍后再试。', closed: '状态服务已停用。' };
export function apply(ctx, legacy = {}) {
  ctx.inject(['pluginDiagnostics'],scope=>{const diag=scope.get('pluginDiagnostics');diag.start('dsh-status-cards');scope.effect(()=>()=>diag.stop('dsh-status-cards'));});
  const settings = new PluginConfig(ctx, { service: 'statusCardsSettings', packageName: 'dsh-status-cards', schema }, legacy);
  const status = new StatusCenter(ctx, settings);
  // Provider secrets are resolved only on the host. Browser receives sanitized values.
  ctx.effect(() => {
    const routes = [
      { path: '/api/dsh-status-cards/opencode-go', read: () => status.getQuota() },
      { path: '/api/dsh-status-cards/deepseek', read: () => status.getDeepSeekBalance() },
    ];
    const stops = routes.map(route => ctx.webServer.register({
      kind: 'exact', path: route.path, auth: 'required',
      // webServer authenticates the request and passes its admitted Peer.
      handler: createStatusRouteHandler({
        read: route.read,
        messages,
        onUnavailable: result => ctx.get('pluginDiagnostics')?.record('dsh-status-cards', 'warn', 'quota.unavailable', { code: result?.code, state: 'failed' }),
        onError: error => ctx.get('pluginDiagnostics')?.record('dsh-status-cards', 'warn', 'route.failed', { name: error instanceof Error ? error.name : typeof error, state: 'failed' }),
      }),
    }));
    return () => { for (const stop of stops) stop(); };
  });
}
