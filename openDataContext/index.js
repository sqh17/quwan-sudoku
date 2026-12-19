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

var DEFAULT_THEME = {
  bg: '#F5EFE0',
  surface: '#FFFBF0',
  cell: '#FFFDF7',
  textGiven: '#3A3226',
  lineBold: '#8B7355',
  textUser: '#B5651D',
};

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
  if (payload.dailyDate) {
    kvList.push({ key: 'dailyDate', value: payload.dailyDate });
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
  // 主域传来的 width/height 是物理像素（content.w * dpr）。
  // 这里按 dpr 缩放坐标系，后面的字号/坐标全部按逻辑像素写，
  // 主域 drawImage 缩回逻辑尺寸后字号才不会缩小 dpr 倍。
  var dpr = (options && options.dpr) || 1;
  var width = ((options && options.width) || sharedCanvas.width) / dpr;
  var height = ((options && options.height) || sharedCanvas.height) / dpr;
  var theme = (options && options.theme) || DEFAULT_THEME;
  var tab = options && options.tab === 'daily' ? 'daily' : 'total';
  var todayDate = (options && options.todayDate) || '';

  sharedCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sharedCtx.clearRect(0, 0, width, height);

  wx.getFriendCloudStorage({
    keyList: tab === 'daily' ? ['dailyBest', 'dailyDate'] : ['totalCleared'],
    success: function (res) {
      var list = (res.data || []).slice();
      if (tab === 'daily') {
        list = list.filter(function (u) {
          return valueOf(u, 'dailyDate') === todayDate && valueOf(u, 'dailyBest') > 0;
        });
        list.sort(function (a, b) {
          return valueOf(a, 'dailyBest') - valueOf(b, 'dailyBest');
        });
      } else {
        list.sort(function (a, b) {
          return valueOf(b, 'totalCleared') - valueOf(a, 'totalCleared');
        });
      }
      drawRank(list.slice(0, 50), width, height, tab, theme);
    },
    fail: function (err) {
      console.warn('[odc] 拉取好友数据失败', err);
      drawMessage('排行榜暂不可用', width, height, theme);
    },
  });
}

function valueOf(user, key) {
  var kv = (user.KVDataList || []).filter(function (d) {
    return d.key === key;
  })[0];
  return kv ? kv.value : '';
}

function numberValue(user, key) {
  return parseInt(valueOf(user, key), 10) || 0;
}

function drawRank(list, width, height, tab, theme) {
  sharedCtx.fillStyle = theme.bg;
  sharedCtx.fillRect(0, 0, width, height);

  sharedCtx.fillStyle = theme.textGiven;
  sharedCtx.font = 'bold 16px sans-serif';
  sharedCtx.textAlign = 'center';
  sharedCtx.textBaseline = 'middle';
  sharedCtx.fillText(tab === 'daily' ? '好友今日用时榜' : '好友通关榜', width / 2, 24);

  if (list.length === 0) {
    drawMessage(tab === 'daily' ? '今天还没有好友完成挑战' : '还没有好友数据', width, height, theme);
    return;
  }

  sharedCtx.font = '13px sans-serif';
  sharedCtx.textAlign = 'left';
  var top = 58;
  var rowH = 42;

  for (var i = 0; i < list.length && top + i * rowH < height - 8; i++) {
    var u = list[i];
    var y = top + i * rowH;

    sharedCtx.fillStyle = i < 3 ? theme.textUser : theme.lineBold;
    sharedCtx.textAlign = 'center';
    sharedCtx.fillText(String(i + 1), 18, y);

    // 头像
    if (u.avatarUrl) {
      try {
        (function (avatarUrl, rowY) {
          var img = wx.createImage();
          img.onload = function () {
            sharedCtx.drawImage(img, 34, rowY - 12, 24, 24);
          };
          img.src = avatarUrl;
        })(u.avatarUrl, y);
      } catch (e) {
        /* 头像加载失败忽略 */
      }
    }

    sharedCtx.textAlign = 'left';
    sharedCtx.fillStyle = theme.textGiven;
    sharedCtx.fillText(truncate(u.nickname || '玩家', 8), 66, y);

    sharedCtx.textAlign = 'right';
    sharedCtx.fillStyle = theme.textUser;
    sharedCtx.fillText(
      tab === 'daily'
        ? formatTime(numberValue(u, 'dailyBest'))
        : String(numberValue(u, 'totalCleared')),
      width - 16,
      y
    );
    sharedCtx.textAlign = 'left';
  }
}

function drawMessage(text, width, height, theme) {
  var colors = theme || DEFAULT_THEME;
  sharedCtx.fillStyle = colors.bg;
  sharedCtx.fillRect(0, 0, width, height);
  sharedCtx.fillStyle = colors.lineBold;
  sharedCtx.font = '14px sans-serif';
  sharedCtx.textAlign = 'center';
  sharedCtx.textBaseline = 'middle';
  sharedCtx.fillText(text, width / 2, height / 2);
}

function formatTime(seconds) {
  var s = Math.max(0, parseInt(seconds, 10) || 0);
  var minutes = Math.floor(s / 60);
  var remain = s % 60;
  return (minutes < 10 ? '0' + minutes : String(minutes)) + ':' +
    (remain < 10 ? '0' + remain : String(remain));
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
