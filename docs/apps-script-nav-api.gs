/**
 * ============================================================================
 * FundPort — Google Apps Script NAV & US Stock Price API Proxy
 * (Settrade Mutual Fund NAV + Yahoo Finance US Stocks / ETFs / USD-THB FX)
 * ============================================================================
 *
 * วิธีติดตั้งและ Deploy เป็น Web App:
 * 1. เปิด Google Sheet หรือไปที่ https://script.google.com/ แล้วสร้างโปรเจกต์ใหม่
 * 2. วางโค้ดทั้งหมดในไฟล์นี้ลงใน Code.gs
 * 3. กดปุ่ม "Deploy" (ทำให้ใช้งานได้) มุมขวาบน -> เลือก "New deployment"
 * 4. คลิกไอคอนรูปเฟืองข้าง "Select type" -> เลือก "Web app"
 * 5. ตั้งค่า:
 *    - Description: FundPort NAV & US Price API
 *    - Execute as: Me (บัญชีของฉัน)
 *    - Who has access: Anyone (ทุกคน)
 * 6. กด "Deploy" และกดอนุญาตสิทธิ์ (Authorize access)
 * 7. คัดลอก "Web app URL" (ลงท้ายด้วย /exec) ไปใส่ในตัวแปร VITE_NAV_API_URL ในไฟล์ .env
 *
 * ตัวอย่างการเรียกใช้งาน:
 * - ดึงกองทุนเดียว:      GET <WEB_APP_URL>?ticker=SCBNDQ(SSF)
 * - ดึงหลายกองทุน:      GET <WEB_APP_URL>?tickers=SCBNDQ(SSF),SCBSEMI(A),KKP%20S-PLUS
 * - ดึงหุ้นสหรัฐฯ เดียว:  GET <WEB_APP_URL>?type=us&ticker=AAPL
 * - ดึงหลายหุ้น + ค่าเงิน: GET <WEB_APP_URL>?type=us&tickers=AAPL,MSFT,VOO,THB=X
 * - ดึงข้อมูลเมตาดาตาหุ้น: GET <WEB_APP_URL>?type=us_meta&ticker=SPCX
 * - บังคับดึงข้อมูลใหม่ไม่ใช้แคช: เพิ่ม &refresh=1 (หรือ &refresh=true)
 *
 * รูปแบบ JSON ที่ส่งกลับ:
 * {
 *   "success": true,
 *   "data": { "SCBNDQ(SSF)": 15.2345, "SCBSEMI(A)": 12.8901 },
 *   "errors": {},
 *   "cached": ["SCBNDQ(SSF)"]
 * }
 */

var TTL_US_STOCK = 600;   // 10 minutes
var TTL_FX = 900;         // 15 minutes (THB=X)
var TTL_US_META = 900;    // 15 minutes (type=us_meta)
var TTL_FUND_NAV = 3600;  // 60 minutes (Settrade mutual fund NAV)
var FETCH_CHUNK_SIZE = 10;
var RETRY_SLEEP_MS = 800;

/**
 * ตรวจสอบว่าพารามิเตอร์ขอ refresh (bypass cache) หรือไม่
 */
function isForceRefresh(params) {
  var val = String((params && params.refresh) || '').trim().toLowerCase();
  return val === '1' || val === 'true';
}

/**
 * ตรวจสอบว่า HTTP status code ควร retry หรือไม่ (429 หรือ 5xx)
 */
function isRetryableStatus(code) {
  return code === 429 || code === 500 || code === 502 || code === 503 || code === 504;
}

/**
 * อ่านค่าจาก ScriptCache อย่างปลอดภัย
 */
function getCacheSafe(cache, key) {
  if (!cache) return null;
  try {
    return cache.get(key);
  } catch (err) {
    return null;
  }
}

/**
 * เขียนค่าลง ScriptCache อย่างปลอดภัย
 */
function putCacheSafe(cache, key, val, ttlSeconds) {
  if (!cache) return;
  try {
    cache.put(key, String(val), ttlSeconds);
  } catch (err) {
    // Ignore cache write errors
  }
}

/**
 * Web App HTTP GET entrypoint
 * รองรับพารามิเตอร์ ?ticker=X หรือ ?tickers=A,B,C
 * และ ?type=us&ticker=AAPL, ?type=us&tickers=AAPL,MSFT,THB=X, ?type=us_meta&ticker=SPCX
 * รองรับ ?refresh=1 เพื่อข้ามแคช
 */
function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var assetType = String(params.type || 'fund').trim().toLowerCase();
  var forceRefresh = isForceRefresh(params);
  var cache = CacheService.getScriptCache();
  var tickerList = [];

  if (params.tickers) {
    var parts = String(params.tickers).split(',');
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].trim();
      if (t) tickerList.push(t);
    }
  } else if (params.ticker) {
    var single = String(params.ticker).trim();
    if (single) tickerList.push(single);
  }

  if (tickerList.length === 0) {
    return jsonResponse({
      success: false,
      data: {},
      errors: { _request: 'กรุณาระบุพารามิเตอร์ ticker หรือ tickers' },
      cached: []
    });
  }

  if (assetType === 'us_meta') {
    var metaTicker = tickerList[0];
    var cleanMetaSymbol = String(metaTicker || '').trim().toUpperCase();
    var metaCacheKey = 'us_meta:' + cleanMetaSymbol;

    if (!forceRefresh) {
      var cachedMetaRaw = getCacheSafe(cache, metaCacheKey);
      if (cachedMetaRaw) {
        try {
          var cachedMeta = JSON.parse(cachedMetaRaw);
          if (cachedMeta && cachedMeta.ticker) {
            return jsonResponse({
              success: true,
              data: cachedMeta,
              errors: {},
              cached: [metaTicker]
            });
          }
        } catch (parseErr) {
          // Fall through to live fetch
        }
      }
    }

    try {
      var metaData = fetchYahooMetadata(metaTicker);
      putCacheSafe(cache, metaCacheKey, JSON.stringify(metaData), TTL_US_META);
      return jsonResponse({
        success: true,
        data: metaData,
        errors: {},
        cached: []
      });
    } catch (metaErr) {
      var metaErrObj = {};
      metaErrObj[metaTicker] = metaErr && metaErr.message ? String(metaErr.message) : String(metaErr);
      return jsonResponse({
        success: false,
        data: {},
        errors: metaErrObj,
        cached: []
      });
    }
  }

  var data = {};
  var errors = {};
  var cached = [];
  var misses = [];

  for (var j = 0; j < tickerList.length; j++) {
    var ticker = tickerList[j];
    var normKey = assetType === 'us'
      ? ('us:' + String(ticker).trim().toUpperCase())
      : ('fund:' + String(ticker).trim());

    if (!forceRefresh) {
      var cachedVal = getCacheSafe(cache, normKey);
      if (cachedVal !== null) {
        var cachedNum = parseFloat(cachedVal);
        if (!isNaN(cachedNum) && cachedNum > 0) {
          data[ticker] = cachedNum;
          cached.push(ticker);
          continue;
        }
      }
    }

    misses.push({
      ticker: ticker,
      cacheKey: normKey
    });
  }

  if (misses.length > 0) {
    fetchTickersBatch(assetType, misses, cache, data, errors);
  }

  var hasData = Object.keys(data).length > 0;
  return jsonResponse({
    success: hasData,
    data: data,
    errors: errors,
    cached: cached
  });
}

/**
 * สร้าง request object สำหรับ UrlFetchApp.fetchAll
 */
function buildFetchRequest(assetType, ticker) {
  if (assetType === 'us') {
    var cleanSymbol = String(ticker || '').trim().toUpperCase();
    return {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/'
        + encodeURIComponent(cleanSymbol)
        + '?interval=1d&range=1d',
      method: 'get',
      muteHttpExceptions: true,
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0'
      }
    };
  }

  var fundSymbol = String(ticker || '').trim();
  return {
    url: 'https://www.settrade.com/api/set/fund/' + encodeURIComponent(fundSymbol) + '/info',
    method: 'get',
    muteHttpExceptions: true,
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0'
    }
  };
}

/**
 * แปลงราคาจาก response ของ Yahoo Finance หรือ Settrade
 */
function parsePriceFromResponse(assetType, ticker, response) {
  var code = response.getResponseCode();
  if (code !== 200) {
    var sourceName = assetType === 'us' ? 'Yahoo Finance' : 'Settrade';
    throw new Error('HTTP ' + code + ' from ' + sourceName + ' for ' + ticker);
  }

  var json = JSON.parse(response.getContentText());

  if (assetType === 'us') {
    var result = json && json.chart && json.chart.result && json.chart.result[0];
    var meta = result && result.meta;
    var price = meta && (meta.regularMarketPrice || meta.previousClose || meta.chartPreviousClose);
    var numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice <= 0) {
      throw new Error('ไม่พบราคาล่าสุดที่ถูกต้องสำหรับ ' + ticker);
    }
    return numPrice;
  }

  var nav = json && (json.nav || json.navPerUnit || (json.fundInfo && json.fundInfo.nav));
  var numNav = parseFloat(nav);
  if (isNaN(numNav) || numNav <= 0) {
    throw new Error('ไม่พบราคา NAV ที่ถูกต้องสำหรับ ' + ticker);
  }
  return numNav;
}

/**
 * คืนค่า TTL (วินาที) ที่เหมาะสมตามประเภทสินทรัพย์
 */
function getTtlForTicker(assetType, ticker) {
  if (assetType === 'us') {
    var upper = String(ticker || '').trim().toUpperCase();
    return upper === 'THB=X' ? TTL_FX : TTL_US_STOCK;
  }
  return TTL_FUND_NAV;
}

/**
 * ดึงราคาหลายรายการแบบขนานด้วย UrlFetchApp.fetchAll (ทีละ 10 รายการ)
 * พร้อม retry 1 ครั้งเมื่อเจอ HTTP 429 หรือ 5xx
 */
function fetchTickersBatch(assetType, items, cache, data, errors) {
  var retryItems = [];

  for (var start = 0; start < items.length; start += FETCH_CHUNK_SIZE) {
    var chunk = items.slice(start, start + FETCH_CHUNK_SIZE);
    var requests = [];
    for (var i = 0; i < chunk.length; i++) {
      requests.push(buildFetchRequest(assetType, chunk[i].ticker));
    }

    var responses = UrlFetchApp.fetchAll(requests);
    for (var k = 0; k < chunk.length; k++) {
      var item = chunk[k];
      var res = responses[k];
      var code = res.getResponseCode();

      if (isRetryableStatus(code)) {
        retryItems.push(item);
        continue;
      }

      try {
        var parsed = parsePriceFromResponse(assetType, item.ticker, res);
        data[item.ticker] = parsed;
        putCacheSafe(cache, item.cacheKey, parsed, getTtlForTicker(assetType, item.ticker));
      } catch (err) {
        errors[item.ticker] = err && err.message ? String(err.message) : String(err);
      }
    }
  }

  if (retryItems.length > 0) {
    Utilities.sleep(RETRY_SLEEP_MS);

    for (var rStart = 0; rStart < retryItems.length; rStart += FETCH_CHUNK_SIZE) {
      var retryChunk = retryItems.slice(rStart, rStart + FETCH_CHUNK_SIZE);
      var retryRequests = [];
      for (var m = 0; m < retryChunk.length; m++) {
        retryRequests.push(buildFetchRequest(assetType, retryChunk[m].ticker));
      }

      var retryResponses = UrlFetchApp.fetchAll(retryRequests);
      for (var n = 0; n < retryChunk.length; n++) {
        var retryItem = retryChunk[n];
        var retryRes = retryResponses[n];
        try {
          var retryParsed = parsePriceFromResponse(assetType, retryItem.ticker, retryRes);
          data[retryItem.ticker] = retryParsed;
          putCacheSafe(
            cache,
            retryItem.cacheKey,
            retryParsed,
            getTtlForTicker(assetType, retryItem.ticker)
          );
        } catch (retryErr) {
          errors[retryItem.ticker] = retryErr && retryErr.message
            ? String(retryErr.message)
            : String(retryErr);
        }
      }
    }
  }
}

/**
 * ดึงราคาหุ้นสหรัฐฯ / ETF / ค่าเงิน (เช่น AAPL, VOO, THB=X) จาก Yahoo Finance
 *
 * @param {string} symbol ชื่อย่อหุ้นสหรัฐฯ หรือสัญลักษณ์ค่าเงิน เช่น "AAPL", "VOO", "THB=X"
 * @returns {number} ราคาล่าสุด
 */
function fetchYahooPrice(symbol) {
  var cleanSymbol = String(symbol || '').trim().toUpperCase();
  if (!cleanSymbol) {
    throw new Error('Symbol is empty');
  }

  var req = buildFetchRequest('us', cleanSymbol);
  var response = UrlFetchApp.fetch(req.url, {
    method: req.method,
    muteHttpExceptions: true,
    headers: req.headers
  });

  if (isRetryableStatus(response.getResponseCode())) {
    Utilities.sleep(RETRY_SLEEP_MS);
    response = UrlFetchApp.fetch(req.url, {
      method: req.method,
      muteHttpExceptions: true,
      headers: req.headers
    });
  }

  return parsePriceFromResponse('us', cleanSymbol, response);
}

/**
 * ดึงข้อมูลเมตาดาตาของหุ้นสหรัฐฯ / ETF จาก Yahoo Finance (พร้อม retry 1 ครั้งเมื่อเจอ 429/5xx)
 *
 * @param {string} symbol ชื่อย่อหุ้นสหรัฐฯ เช่น "SPCX", "VOO", "AAPL"
 * @returns {object} { ticker, name, instrumentType, assetSubtype, exchange, currency, priceUsd }
 */
function fetchYahooMetadata(symbol) {
  var cleanSymbol = String(symbol || '').trim().toUpperCase();
  if (!cleanSymbol) {
    throw new Error('Symbol is empty');
  }

  var req = buildFetchRequest('us', cleanSymbol);
  var response = UrlFetchApp.fetch(req.url, {
    method: req.method,
    muteHttpExceptions: true,
    headers: req.headers
  });

  if (isRetryableStatus(response.getResponseCode())) {
    Utilities.sleep(RETRY_SLEEP_MS);
    response = UrlFetchApp.fetch(req.url, {
      method: req.method,
      muteHttpExceptions: true,
      headers: req.headers
    });
  }

  var code = response.getResponseCode();
  if (code === 404) {
    throw new Error('ไม่พบข้อมูลหุ้น ' + cleanSymbol + ' บน Yahoo Finance');
  }
  if (code !== 200) {
    throw new Error('HTTP ' + code + ' from Yahoo Finance for ' + cleanSymbol);
  }

  var json = JSON.parse(response.getContentText());
  if (json && json.chart && json.chart.error) {
    throw new Error('ไม่พบข้อมูลหุ้น ' + cleanSymbol + ' บน Yahoo Finance');
  }

  var result = json && json.chart && json.chart.result && json.chart.result[0];
  var meta = result && result.meta;
  if (!meta) {
    throw new Error('ไม่พบข้อมูลหุ้น ' + cleanSymbol + ' บน Yahoo Finance');
  }

  var instrumentType = String(meta.instrumentType || '').trim();
  var assetSubtype = instrumentType.toUpperCase() === 'ETF' ? 'ETF' : 'STOCK';
  var rawPrice = parseFloat(meta.regularMarketPrice || meta.previousClose || meta.chartPreviousClose);

  return {
    ticker: cleanSymbol,
    name: String(meta.longName || meta.shortName || '').trim(),
    instrumentType: instrumentType,
    assetSubtype: assetSubtype,
    exchange: String(meta.fullExchangeName || meta.exchangeName || '').trim(),
    currency: String(meta.currency || 'USD').trim(),
    priceUsd: (!isNaN(rawPrice) && rawPrice > 0) ? rawPrice : 0
  };
}

/**
 * ดึงราคา NAV ล่าสุดของกองทุนรวมจาก Settrade
 * (สามารถแทนที่ด้วยฟังก์ชัน setMutualfund ที่ท่านใช้อยู่ใน Google Sheets ได้ทันที)
 *
 * @param {string} ticker ชื่อย่อกองทุน เช่น "SCBNDQ(SSF)", "SCBSEMI(A)"
 * @returns {number} ราคา NAV ล่าสุด
 */
function setMutualfund(ticker) {
  var symbol = String(ticker || '').trim();
  if (!symbol) {
    throw new Error('Ticker is empty');
  }

  var req = buildFetchRequest('fund', symbol);
  var response = UrlFetchApp.fetch(req.url, {
    method: req.method,
    muteHttpExceptions: true,
    headers: req.headers
  });

  if (isRetryableStatus(response.getResponseCode())) {
    Utilities.sleep(RETRY_SLEEP_MS);
    response = UrlFetchApp.fetch(req.url, {
      method: req.method,
      muteHttpExceptions: true,
      headers: req.headers
    });
  }

  return parsePriceFromResponse('fund', symbol, response);
}

/**
 * สร้าง JSON ContentService response
 */
function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
