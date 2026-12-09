/**
 * ============================================================================
 * FundPort — Google Apps Script NAV API Proxy (Settrade Mutual Fund NAV)
 * ============================================================================
 *
 * วิธีติดตั้งและ Deploy เป็น Web App:
 * 1. เปิด Google Sheet หรือไปที่ https://script.google.com/ แล้วสร้างโปรเจกต์ใหม่
 * 2. วางโค้ดทั้งหมดในไฟล์นี้ลงใน Code.gs (หากมีฟังก์ชัน setMutualfund(ticker) อยู่แล้วในโปรเจกต์
 *    ให้ใช้ฟังก์ชันเดิมของท่านได้ หรือปรับปรุงฟังก์ชัน setMutualfund ด้านล่างตามต้องการ)
 * 3. กดปุ่ม "Deploy" (ทำให้ใช้งานได้) มุมขวาบน -> เลือก "New deployment" (การทำให้ใช้งานได้รายการใหม่)
 * 4. คลิกไอคอนรูปเฟืองข้าง "Select type" -> เลือก "Web app" (เว็บแอป)
 * 5. ตั้งค่า:
 *    - Description: FundPort NAV API
 *    - Execute as: Me (บัญชีของฉัน)
 *    - Who has access: Anyone (ทุกคน) — เพื่อให้เว็บ FundPort เรียก GET ได้โดยไม่ติด CORS/Auth redirect
 * 6. กด "Deploy" และกดอนุญาตสิทธิ์ (Authorize access) หากระบบถาม
 * 7. คัดลอก "Web app URL" (ลงท้ายด้วย /exec) ไปใส่ในตัวแปร VITE_NAV_API_URL ในไฟล์ .env
 *
 * ตัวอย่างการเรียกใช้งาน:
 * - ดึงกองทุนเดียว:   GET <WEB_APP_URL>?ticker=SCBNDQ(SSF)
 * - ดึงหลายกองทุน:   GET <WEB_APP_URL>?tickers=SCBNDQ(SSF),SCBSEMI(A),KKP%20S-PLUS
 *
 * รูปแบบ JSON ที่ส่งกลับ:
 * {
 *   "success": true,
 *   "data": { "SCBNDQ(SSF)": 15.2345, "SCBSEMI(A)": 12.8901 },
 *   "errors": {}
 * }
 */

/**
 * Web App HTTP GET entrypoint
 * รองรับพารามิเตอร์ ?ticker=X หรือ ?tickers=A,B,C
 */
function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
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
      errors: { _request: 'กรุณาระบุพารามิเตอร์ ticker หรือ tickers' }
    });
  }

  var data = {};
  var errors = {};

  for (var j = 0; j < tickerList.length; j++) {
    var ticker = tickerList[j];
    try {
      var nav = setMutualfund(ticker);
      var parsed = parseFloat(nav);
      if (!isNaN(parsed) && parsed > 0) {
        data[ticker] = parsed;
      } else {
        errors[ticker] = 'ไม่พบราคา NAV ที่ถูกต้องสำหรับ ' + ticker;
      }
    } catch (err) {
      errors[ticker] = err && err.message ? String(err.message) : String(err);
    }
  }

  var hasData = Object.keys(data).length > 0;
  return jsonResponse({
    success: hasData,
    data: data,
    errors: errors
  });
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

  var url = 'https://www.settrade.com/api/set/fund/' + encodeURIComponent(symbol) + '/info';
  var response = UrlFetchApp.fetch(url, {
    method: 'get',
    muteHttpExceptions: true,
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0'
    }
  });

  var code = response.getResponseCode();
  if (code !== 200) {
    throw new Error('HTTP ' + code + ' from Settrade for ' + symbol);
  }

  var json = JSON.parse(response.getContentText());
  var nav = json && (json.nav || json.navPerUnit || (json.fundInfo && json.fundInfo.nav));
  var num = parseFloat(nav);
  if (isNaN(num) || num <= 0) {
    throw new Error('NAV not found in Settrade response for ' + symbol);
  }
  return num;
}

/**
 * สร้าง JSON ContentService response
 */
function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
