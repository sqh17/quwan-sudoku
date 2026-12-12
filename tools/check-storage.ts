/**
 * 存储降级回归测试：
 * 真机 storage SDK 暂时返回 Failed to fetch 时，写入不应抛异常或清理旧存档，
 * 当前会话应继续使用内存缓存。
 */

let failures = 0;

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

async function main(): Promise<void> {
  let writeFails = true;
  let removals = 0;
  const originalWarn = console.warn;
  console.warn = () => undefined;

  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: () => '',
    setStorageSync: () => {
      if (writeFails) {
        throw new Error('APP-SERVICE-SDK:setStorageSync:fail TypeError: Failed to fetch');
      }
    },
    removeStorageSync: () => {
      removals++;
    },
  };

  const storage = await import('../src/managers/Storage');
  const profile = storage.defaultProfile();
  profile.totalCleared = 9;

  console.log('\n[1] 非容量错误不清理旧存档');
  check('首次写入返回失败但不抛异常', storage.saveProfile(profile) === false);
  check('没有误删棋盘存档', removals === 0, `实际 remove=${removals}`);

  console.log('\n[2] 本次会话使用内存档案');
  check('读取到内存中的通关数', storage.loadProfile().totalCleared === 9, `实际 ${storage.loadProfile().totalCleared}`);
  check('内存档案存在后不误判为首次启动', storage.storageHasNoProfile() === false);

  console.log('\n[3] storage 恢复后继续持久化');
  writeFails = false;
  check('恢复后写入成功', storage.saveProfile(profile));
  check('恢复后仍可读取', storage.loadProfile().totalCleared === 9);

  console.warn = originalWarn;
  console.log('');
  if (failures > 0) {
    console.error(`❌ 存储降级校验失败：${failures} 项\n`);
    process.exit(1);
  }
  console.log('✅ 存储降级校验通过\n');
}

void main();
