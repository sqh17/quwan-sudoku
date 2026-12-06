/**
 * 开放数据域入口 —— 对齐规格书 §11
 *
 * 开放数据域是一个独立沙箱：
 *  - 只能访问 wx.getFriendCloudStorage / getUserCloudStorage 等有限 API
 *  - 不能访问主域的 canvas / storage / 网络
 *  - 与主域通过 wx.getOpenDataContext().postMessage 单向通信
 *
 * MVP 阶段这里只做两件事：
 *  1. 接收主域上报的分数，写入 wx.setUserCloudStorage
 *  2. 收到 'render' 消息时把排行榜画到 sharedCanvas 上
 *
 * 用纯 JS 写（不参与主包 esbuild 打包），因为开放数据域是独立包。
 */

/* eslint-disable no-undef */

var sharedCanvas = wx.getSharedCanvas();
var sharedCtx = sharedCanvas.getContext('2d');

/** 最近一次收到的排行数据 */
var lastRankData = null;

/**
 * 上报分数到微信云存储（好友排行榜的数据源）。
 * key 必须在 MP 后台配置过，否则 setUserCloudStorage 会失败。
 */
function reportScore(payload) {
  if (!payload || typeof payload.totalCleared !== 'number') return;

  var kvList = [
    { key: 'totalCleared', value: String(payload.totalCleared) },
  ];
  if (payload.dailyBest > 0) {
    kvList.push({ key: 'dailyBest', value: String(payload.dailyBest) });
  }

  wx.setUserCloudStorage({
    KVDataList: kvList,
    success: function () {
      console.log('[odc] 上报成功', kvList);
    },
    fail: function (err) {
      console.warn('[odc] 上报失败', err);
    },
  });
}

/**
 * 拉取好友数据并绘制排行榜。
 * 失败时画「排行榜暂不可用」，不报错（§13 开放数据域降级）。
 */
function renderRank(options) {
  var width = (options && options.width) || sharedCanvas.width;
  var height = (options && options.height) || sharedCanvas.height;

  sharedCtx.clearRect(0, 0, width, height);

  wx.getFriendCloudStorage({
    keyList: ['totalCleared'],
    success: function (res) {
      var list = (res.data || []).slice();
      list.sort(function (a, b) {
        return scoreOf(b) - scoreOf(a);
      });
      lastRankData = list.slice(0, 20);
      drawRank(lastRankData, width, height);
    },
    fail: function (err) {
      console.warn('[odc] 拉取好友数据失败', err);
      drawMessage('排行榜暂不可用', width, height);
    },
  });
}

function scoreOf(user) {
  var kv = (user.KVDataList || []).filter(function (d) {
    return d.key === 'totalCleared';
  })[0];
  return kv ? parseInt(kv.value, 10) || 0 : 0;
}

function drawRank(list, width, height) {
  sharedCtx.fillStyle = '#F5EFE0';
  sharedCtx.fillRect(0, 0, width, height);

  sharedCtx.fillStyle = '#3A3226';
  sharedCtx.font = 'bold 16px sans-serif';
  sharedCtx.textAlign = 'center';
  sharedCtx.textBaseline = 'middle';
  sharedCtx.fillText('好友通关榜', width / 2, 24);

  if (list.length === 0) {
    drawMessage('还没有好友数据', width, height);
    return;
  }

  sharedCtx.font = '13px sans-serif';
  sharedCtx.textAlign = 'left';
  var top = 56;
  var rowH = 32;

  for (var i = 0; i < list.length && top + i * rowH < height - 8; i++) {
    var u = list[i];
    var y = top + i * rowH;

    sharedCtx.fillStyle = i < 3 ? '#B5651D' : '#8B7355';
    sharedCtx.fillText(String(i + 1), 16, y);

    // 头像
    if (u.avatarUrl) {
      try {
        var img = wx.createImage();
        img.src = u.avatarUrl;
        sharedCtx.drawImage(img, 34, y - 12, 24, 24);
      } catch (e) {
        /* 头像加载失败忽略 */
      }
    }

    sharedCtx.fillStyle = '#3A3226';
    sharedCtx.fillText(truncate(u.nickname || '玩家', 8), 66, y);

    sharedCtx.textAlign = 'right';
    sharedCtx.fillStyle = '#B5651D';
    sharedCtx.fillText(String(scoreOf(u)), width - 16, y);
    sharedCtx.textAlign = 'left';
  }
}

function drawMessage(text, width, height) {
  sharedCtx.fillStyle = '#F5EFE0';
  sharedCtx.fillRect(0, 0, width, height);
  sharedCtx.fillStyle = '#8B7355';
  sharedCtx.font = '14px sans-serif';
  sharedCtx.textAlign = 'center';
  sharedCtx.textBaseline = 'middle';
  sharedCtx.fillText(text, width / 2, height / 2);
}

function truncate(s, max) {
  return s.length > max ? s.slice(0, max) + '…' : s;
}

// ---------------------------------------------------------------------------
// 消息监听
// ---------------------------------------------------------------------------
wx.onMessage(function (msg) {
  if (!msg || !msg.type) return;
  switch (msg.type) {
    case 'report':
      reportScore(msg);
      break;
    case 'render':
      renderRank(msg);
      break;
    case 'clear':
      sharedCtx.clearRect(0, 0, sharedCanvas.width, sharedCanvas.height);
      break;
    default:
      console.log('[odc] 未知消息', msg.type);
  }
});
