/**
 * 存储降级回归测试：
 * 真机 storage SDK 暂时返回 Failed to fetch 时，写入不应抛异常或清理旧存档，
 * 当前会话继续使用内存缓存，并只给玩家一次提示；
 * 容量不足时仍按 §13 #1 清理最旧存档后重试。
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
  type WriteMode = 'sdk' | 'ok' | 'quota-once';
  let writeMode: WriteMode = 'sdk';
  let quotaThrown = false;
  let removals = 0;
  let toasts = 0;
  const originalWarn = console.warn;
  console.warn = () => undefined;

  const oldBoard = {
    levelId: 'EASY_001',
    difficulty: 'EASY' as const,
    size: 9 as const,
    currentGrid: new Array(81).fill(0),
    notesGrid: Array.from({ length: 81 }, () => [] as number[]),
    elapsedSeconds: 1,
    heartsLeft: 0,
    freeHintUsed: false,
    savedAt: 1000,
  };

  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => (key === 'SAVED_BOARD_EASY' ? oldBoard : ''),
    setStorageSync: () => {
      if (writeMode === 'sdk') {
        throw new Error('APP-SERVICE-SDK:setStorageSync:fail TypeError: Failed to fetch');
      }
      if (writeMode === 'quota-once' && !quotaThrown) {
        quotaThrown = true;
        throw new Error('setStorageSync:fail exceed storage quota size limit');
      }
    },
    removeStorageSync: () => {
      removals++;
    },
    showToast: () => {
      toasts++;
    },
  };

  const storage = await import('../src/managers/Storage');
  const profile = storage.defaultProfile();
  profile.totalCleared = 9;
  check('默认未跳过分步教学', profile.tutorialGuideSkipped === false);
  check('默认未完成唯一余数教学', profile.uniqueGuideSeen === false);
  check('默认未完成排除法教学', profile.exclusionGuideSeen === false);

  console.log('\n[1] 非容量错误不清理旧存档');
  check('首次写入返回失败但不抛异常', storage.saveProfile(profile) === false);
  check('没有误删棋盘存档', removals === 0, `实际 remove=${removals}`);
  check('玩家收到一次性存储降级提示', toasts === 1, `实际 toast=${toasts}`);

  console.log('\n[2] 本次会话使用内存档案');
  check('读取到内存中的通关数', storage.loadProfile().totalCleared === 9, `实际 ${storage.loadProfile().totalCleared}`);
  check('内存档案存在后不误判为首次启动', storage.storageHasNoProfile() === false);
  storage.saveAdState(storage.defaultAdState('2026-12-12'));
  check('多次失败不会重复弹提示', toasts === 1, `实际 toast=${toasts}`);

  console.log('\n[3] storage 恢复后继续持久化');
  writeMode = 'ok';
  check('恢复后写入成功', storage.saveProfile(profile));
  check('恢复后仍可读取', storage.loadProfile().totalCleared === 9);

  console.log('\n[4] 容量不足仍按规格清理最旧存档后重试');
  writeMode = 'quota-once';
  quotaThrown = false;
  const beforeRemovals = removals;
  const board = {
    levelId: 'MEDIUM_001',
    difficulty: 'MEDIUM' as const,
    size: 9 as const,
    currentGrid: Array(81).fill(0),
    notesGrid: Array.from({ length: 81 }, () => []),
    elapsedSeconds: 10,
    heartsLeft: 0,
    freeHintUsed: false,
    savedAt: 9999,
  };
  check('容量不足时重试写入成功', storage.saveBoard(board));
  check('清理了最旧的棋盘存档', removals === beforeRemovals + 1, `实际 remove=${removals - beforeRemovals}`);
  check('容量不足不弹 SDK 不可用提示', toasts === 1, `实际 toast=${toasts}`);

  console.warn = originalWarn;
  console.log('');
  if (failures > 0) {
    console.error(`❌ 存储降级校验失败：${failures} 项\n`);
    process.exit(1);
  }
  console.log('✅ 存储降级校验通过\n');
}

void main();
