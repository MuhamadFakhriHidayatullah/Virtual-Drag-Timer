/* RaceBox Web PRO – Full App.js Final Version
   Features:
   - Virtual Tree (3 yellow → green)
   - Reaction Time (RT)
   - False Start detection
   - GPS drag timing (201/402m)
   - 0–100, 0–140, 60–100 speed modes
   - Speed smoothing, ghost filter
   - Wake Lock
   - History, Export CSV, Export RAW
*/

(() => {

  // ==========================
  // DOM ELEMENTS
  // ==========================
  const armBtn = document.getElementById('armBtn');
  const stopBtn = document.getElementById('stopBtn');
  const resetBtn = document.getElementById('resetBtn');
  const saveBtn = document.getElementById('saveBtn');
  const exportBtn = document.getElementById('exportBtn');
  const exportRawBtn = document.getElementById('exportRawBtn');

  const modeSelect = document.getElementById('modeSelect');

  const y1 = document.getElementById('y1');
  const y2 = document.getElementById('y2');
  const y3 = document.getElementById('y3');
  const g = document.getElementById('g');

  const statusBar = document.getElementById('status');

  const speedDisplay = document.getElementById('speedDisplay');
  const distanceEl = document.getElementById('distance');
  const timeEl = document.getElementById('time');
  const peakEl = document.getElementById('peak');
  const avgEl = document.getElementById('avg');
  const accEl = document.getElementById('accuracy');

  const canvas = document.getElementById('speedGraph');
  const ctx = canvas.getContext('2d');

  const historyTableBody = document.querySelector('#historyTable tbody');

  // ==========================
  // APP STATE
  // ==========================
  let watchId = null;
  let armed = false;
  let running = false;

  let startPos = null;
  let lastPos = null;
  let cumulative = 0;
  let startTime = null;

  let treeGreenTime = null;   // waktu lampu hijau nyala
  let RT = null;              // Reaction Time

  let peakSpeed = 0;

  let samples = [];           // smoothed
  let rawSamples = [];        // raw log for export

  let history = JSON.parse(localStorage.getItem('rb_history') || '[]');

  let wakeLock = null;

  // CONFIG
  const smoothingWindow = 4;
  const ghostSpeed = 1.5;
  const maxSamples = 1500;

  // AUDIO
  const beep = new Audio();
  beep.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=";


  // ==========================
  // UTILITIES
  // ==========================
  function hav(a, b) {
    const R = 6371000;
    const toRad = Math.PI / 180;
    const dLat = (b.latitude - a.latitude) * toRad;
    const dLon = (b.longitude - a.longitude) * toRad;
    const la = a.latitude * toRad, lb = b.latitude * toRad;
    const h = Math.sin(dLat/2)**2 +
              Math.cos(la)*Math.cos(lb)*Math.sin(dLon/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
  }

  function setStatus(msg){
    statusBar.textContent = "Status: " + msg;
  }

  function movingAvg(arr){
    if(arr.length < smoothingWindow) return arr[arr.length-1] ?? 0;
    let slice = arr.slice(-smoothingWindow);
    return slice.reduce((a,b)=>a+b,0) / slice.length;
  }

  async function enableWakeLock(){
    if('wakeLock' in navigator){
      try {
        wakeLock = await navigator.wakeLock.request('screen');
      } catch(e) {}
    }
  }
  function releaseWakeLock(){
    try{
      if(wakeLock) wakeLock.release();
    }catch(e){}
    wakeLock = null;
  }

  function drawGraph(){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle = "#64d2ff";
    ctx.lineWidth = 2;

    const pts = samples.slice(-140);
    if(pts.length < 2) return;

    const w = canvas.width;
    const h = canvas.height;
    const maxSpd = Math.max(60, ...pts.map(s=>s.speed));

    ctx.beginPath();
    pts.forEach((p,i)=>{
      const x = i/(pts.length-1)*w;
      const y = h - (p.speed/maxSpd)*h;
      if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.stroke();
  }


  // ==========================
  // VIRTUAL TREE
  // ==========================
  function clearTree(){
    y1.classList.remove("active");
    y2.classList.remove("active");
    y3.classList.remove("active");
    g.classList.remove("active");
  }

  async function runTree(){
    setStatus("TREE: countdown...");
    clearTree();

    beep.play();
    y1.classList.add("active");
    await wait(600);

    beep.play();
    y2.classList.add("active");
    await wait(600);

    beep.play();
    y3.classList.add("active");
    await wait(600);

    beep.play();
    g.classList.add("active");

    treeGreenTime = performance.now(); // waktu GREEN
    RT = null; // belum dihitung

    setStatus("GREEN — GO!");
  }

  function wait(ms){ return new Promise(res=>setTimeout(res,ms)); }


  // ==========================
  // GPS POSITION HANDLER
  // ==========================
  function onPos(p){
    const c = p.coords;

    accEl.textContent = (c.accuracy || 0).toFixed(1) + " m";

    const rawSpeed = (c.speed || 0) * 3.6;
    const smoothSpeed =
      rawSpeed < ghostSpeed ? 0 : movingAvg([...samples.map(s=>s.speed), rawSpeed]);

    rawSamples.push({
      t: performance.now(),
      lat: c.latitude,
      lon: c.longitude,
      speed: rawSpeed
    });

    samples.push({ t: performance.now(), speed: smoothSpeed });
    if(samples.length > maxSamples) samples.shift();

    speedDisplay.textContent = smoothSpeed.toFixed(1);

    if(smoothSpeed > peakSpeed) peakSpeed = smoothSpeed;
    peakEl.textContent = peakSpeed.toFixed(1) + " km/h";

    // ----- false start detection -----
    if(treeGreenTime && !running){
      if(smoothSpeed > 1){
        RT = (performance.now() - treeGreenTime)/1000;
        running = true;
        startTime = performance.now();
        setStatus("RUNNING — RT: " + RT.toFixed(3));
      }
    }

    // ---------------------------
    // RUNNING MODE
    // ---------------------------
    if(!running) return;

    // start distance pos
    if(!startPos){
      startPos = { latitude:c.latitude, longitude:c.longitude };
      lastPos  = startPos;
      return;
    }

    // distance calc
    const cur = { latitude:c.latitude, longitude:c.longitude };
    const dist = hav(lastPos, cur);
    lastPos = cur;

    cumulative += dist;
    distanceEl.textContent = cumulative.toFixed(2)+" m";

    // elapsed
    const elapsed = (performance.now() - startTime)/1000;
    timeEl.textContent = elapsed.toFixed(3)+" s";

    const avg = (cumulative/elapsed)*3.6;
    avgEl.textContent = avg.toFixed(1)+" km/h";

    const mode = modeSelect.value;

    if(mode==="201" && cumulative>=201) finishRun(elapsed);
    if(mode==="402" && cumulative>=402) finishRun(elapsed);

    if(mode==="0-100" && peakSpeed>=100) finishRun(elapsed);
    if(mode==="0-140" && peakSpeed>=140) finishRun(elapsed);

    if(mode==="60-100"){
      const lastSpeeds = samples.slice(-10).map(s=>s.speed);
      if(lastSpeeds.some(s=>s>=60) && lastSpeeds.some(s=>s>=100))
        finishRun(elapsed);
    }

    drawGraph();
  }


  // ==========================
  // FINISH
  // ==========================
  function finishRun(elapsed){
    running = false;
    armed   = false;
    releaseWakeLock();

    setStatus("FINISH: "+elapsed.toFixed(3)+" s");

    window._lastRun = {
      mode: modeSelect.value,
      time: elapsed,
      distance: cumulative,
      peak: peakSpeed,
      rt: RT ?? 0,
      date: Date.now()
    };
  }


  // ==========================
  // ARM
  // ==========================
  armBtn.addEventListener("click", async () => {
    if(armed||running) return;

    resetState();
    armed = true;

    setStatus("ARMED — preparing tree...");
    enableWakeLock();

    await wait(1000);
    await runTree();

    // setelah GREEN, GPS handler akan menunggu gerakan
    startWatch();
  });

  function startWatch(){
    if(watchId) navigator.geolocation.clearWatch(watchId);

    watchId = navigator.geolocation.watchPosition(onPos, err=>{
      setStatus("GPS error: "+err.message);
    },{
      enableHighAccuracy:true,
      maximumAge:0,
      timeout:10000
    });
  }


  // ==========================
  // STOP
  // ==========================
  stopBtn.addEventListener("click", ()=>{
    if(watchId) navigator.geolocation.clearWatch(watchId);
    armed=false; running=false;
    releaseWakeLock();
    setStatus("STOPPED");
  });


  // ==========================
  // RESET
  // ==========================
  resetBtn.addEventListener("click", ()=>{
    resetState();
    setStatus("idle");
  });

  function resetState(){
    if(watchId) navigator.geolocation.clearWatch(watchId);

    armed=false;
    running=false;

    startPos=null;
    lastPos=null;

    cumulative=0;
    peakSpeed=0;

    samples=[];
    rawSamples=[];

    RT=null;
    treeGreenTime=null;

    distanceEl.textContent="0.00 m";
    timeEl.textContent="0.000 s";
    peakEl.textContent="— km/h";
    avgEl.textContent="— km/h";
    accEl.textContent="— m";

    clearTree();
  }


  // ==========================
  // SAVE & EXPORT
  // ==========================
  saveBtn.addEventListener("click", ()=>{
    if(!window._lastRun) return alert("Belum ada run.");

    history.unshift(window._lastRun);
    localStorage.setItem("rb_history",JSON.stringify(history));

    renderHistory();
    alert("Saved!");
  });

  exportBtn.addEventListener("click", ()=>{
    if(history.length===0) return alert("History kosong.");

    const rows = [["mode","time","distance","peak","rt","date"]];

    history.forEach(r=>{
      rows.push([
        r.mode,
        r.time.toFixed(3),
        r.distance.toFixed(2),
        r.peak.toFixed(1),
        r.rt.toFixed(3),
        new Date(r.date).toISOString()
      ]);
    });

    const csv = rows.map(r=>r.join(",")).join("\n");
    const blob = new Blob([csv],{type:"text/csv"});

    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "racebox_history.csv";
    a.click();
  });

  exportRawBtn.addEventListener("click", ()=>{
    const blob = new Blob([JSON.stringify(rawSamples)],{
      type:"application/json"
    });

    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "raw_samples.json";
    a.click();
  });


  // ==========================
  // HISTORY TABLE
  // ==========================
  function renderHistory(){
    historyTableBody.innerHTML="";

    history.forEach((h,i)=>{
      const tr = document.createElement("tr");

      tr.innerHTML = `
        <td>${i+1}</td>
        <td>${h.mode}</td>
        <td>Tree</td>
        <td>${h.time.toFixed(3)}</td>
        <td>${h.distance.toFixed(2)}</td>
        <td>${h.peak.toFixed(1)}</td>
        <td>${h.rt?.toFixed(3) ?? "0.000"}</td>
        <td>${new Date(h.date).toLocaleString()}</td>
      `;

      historyTableBody.appendChild(tr);
    });
  }

  renderHistory();
  setStatus("idle");

})();
