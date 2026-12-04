const data = globalThis.ICA_DATA;
const panelNine = globalThis.ICA_PANEL_NINE;
const auditData = globalThis.ICA_CONCENTRATIONS;
const concentrationAPI = globalThis.ICAConcentrations;
const maximum = [5,Infinity,9,.035,.315,.15,.0001,.0025,.12,.1,1000,25];
const minimum = [0,5,6.5,0,0,0,0,0,0,0,0,0];

function forward(layers, input) {
  return layers.reduce((values, layer, index) => layer.w.map((weights, j) => {
    const linear = weights.reduce((sum, weight, k) => sum + weight*values[k], layer.b[j]);
    return index < layers.length-1 ? Math.max(0,linear) : linear;
  }), input);
}

function formula(values) {
  const excess = values.map((x,i) => Math.max(0,x/maximum[i]-1,minimum[i]/Math.max(x,1e-12)-1));
  const count = excess.filter(x=>x>0).length;
  const f1 = 100*count/12;
  const sum = excess.reduce((a,b)=>a+b,0);
  const f3 = 100*sum/(1+sum);
  return {ica:100-Math.sqrt((2*f1*f1+f3*f3)/3),count,f1,f3};
}

function formulaPeriod(monitors) {
  if (monitors.length<4 || monitors.some(row=>row.length!==12 || row.some(v=>!Number.isFinite(v)||v<0))) {
    throw new Error('Se requieren al menos cuatro monitoreos completos de doce parámetros.');
  }
  const excess = monitors.map(row=>row.map((x,i)=>Math.max(0,x/maximum[i]-1,minimum[i]/Math.max(x,1e-12)-1)));
  const failedParameters = maximum.filter((_,i)=>excess.some(row=>row[i]>0)).length;
  const failedResults = excess.flat().filter(x=>x>0).length;
  const total = monitors.length*12;
  const nse = excess.flat().reduce((a,b)=>a+b,0)/total;
  const f1 = 100*failedParameters/12, f2 = 100*failedResults/total, f3 = 100*(1-1/(1+nse));
  return {ica:100-Math.sqrt((f1*f1+f2*f2+f3*f3)/3),f1,f2,f3,nse};
}

function predictFull(values) {
  const {layers,mean,scale} = data.complete;
  const [logit] = forward(layers,values.map((v,i)=>(v-mean[i])/scale[i]));
  return 100/(1+Math.exp(-logit));
}

function predictThreeLegacy(values) {
  const m = data.multi;
  const x = values.map((v,i)=>(Math.log1p(v/m.xu[i])-m.xmean[i])/m.xscale[i]);
  const estimates = forward(m.layers,x).map((v,i)=>m.yu[i]*Math.expm1(Math.max(0,Math.min(25,v*m.yscale[i]+m.ymean[i]))));
  const all = Object.fromEntries([...data.inputs.map((p,i)=>[p,values[i]]),...data.outputs.map((p,i)=>[p,estimates[i]])]);
  return {estimates,...formula(data.order.map(p=>all[p]))};
}

function predictNineLegacy(values) {
  const panel = panelNine;
  const all = Array(data.order.length);
  const z = panel.inputs.map((p,i)=>{
    const j = data.order.indexOf(p);
    all[j] = values[i];
    return (Math.log1p(values[i]/panel.units[j])-panel.mean[j])/panel.scale[j];
  });
  const estimates = forward([{w:panel.w,b:panel.b}],z).map((value,i)=>{
    const j = data.order.indexOf(panel.outputs[i]);
    all[j] = panel.units[j]*Math.expm1(Math.max(0,Math.min(25,value*panel.scale[j]+panel.mean[j])));
    return all[j];
  });
  return {estimates,...formula(all)};
}

function predictAudited(panel,values) {
  const prediction=concentrationAPI.predictPanel(panel,values);
  return {...prediction,...formula(prediction.all)};
}
function predictThree(values) { return predictAudited('historico3',values); }
function predictNine(values) { return predictAudited('historico9',values); }
function predictIntensive(inputs,flags,metadata={},withField=false,withContext=false) {
  const all=Array(12).fill(0),censored=Array(12).fill(false);
  data.inputs.forEach((p,i)=>{const j=data.order.indexOf(p);all[j]=inputs[i];censored[j]=flags[i];});
  const prediction=globalThis.ICARetrained.predict((withField?'campo':'tres')+'_ctx'+Number(withContext),all,censored,metadata);
  return {...prediction,...formula(prediction.all)};
}

function classifyICA(value) {
  if (value>=90) return {key:'excelente', label:'Excelente'};
  if (value>=75) return {key:'bueno', label:'Bueno'};
  if (value>=45) return {key:'regular', label:'Regular'};
  if (value>=30) return {key:'malo', label:'Malo'};
  return {key:'pesimo', label:'Pésimo'};
}

if (typeof module !== 'undefined') module.exports = {predictFull,predictThree,predictNine,predictAudited,predictIntensive,predictThreeLegacy,predictNineLegacy,formula,formulaPeriod,classifyICA};

if (typeof document !== 'undefined') {
  const byId = id=>document.getElementById(id);
  const number = new Intl.NumberFormat('es-PE',{maximumSignificantDigits:5});
  const format = value=>value===null ? '—' : number.format(value);
  const scoreFormat = new Intl.NumberFormat('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const scoreColors = {excelente:['#3b6fbe','#eff5fe'],bueno:['#087c8d','#edf8fa'],regular:['#45845c','#edf7ed'],malo:['#966f19','#fcf7e7'],pesimo:['#aa4550','#fff0f1']};
  const infoIcon = '<svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M10 9v4m0-7v.2"/></svg>';
  function gauge(value) {
    const point = (v,r=125)=>{const a=Math.PI*(1-v/100);return [150+r*Math.cos(a),145-r*Math.sin(a)]};
    const cuts = [[0,30,'#b86b72'],[30,45,'#c5a455'],[45,75,'#83b594'],[75,90,'#6eafb9'],[90,100,'#7c9dcf']];
    const arcs = cuts.map(([start,end,color])=>{
      const a=point(start+.6),b=point(end-.6);
      return `<path d="M${a.join(' ')} A125 125 0 0 1 ${b.join(' ')}" stroke="${color}" stroke-width="8" fill="none" stroke-linecap="round"/>`;
    }).join('');
    const dot=point(Math.max(0,Math.min(100,value)));
    return `<div class="gauge"><svg viewBox="0 0 300 165" aria-hidden="true">${arcs}<g class="gauge-pointer" style="--needle-start:${-Math.max(0,Math.min(100,value))*1.8}deg"><circle cx="${dot[0]}" cy="${dot[1]}" r="8" fill="var(--deep)" stroke="white" stroke-width="3"/></g></svg><div class="gauge-values"><strong class="index-value">${scoreFormat.format(value)}</strong><div class="score-total">de 100 puntos</div></div><div class="gauge-labels" aria-hidden="true"><span>0</span><span>100</span></div></div>`;
  }
  const classificationRows = [...document.querySelectorAll('.ica-table tbody tr')];
  function markClassification(results = []) {
    for (const row of classificationRows) {
      row.classList.remove('ica-selected');
      row.querySelector('.ica-marks').replaceChildren();
    }
    for (const {label,value} of results) {
      const row = byId('ica-'+classifyICA(value).key);
      const mark = document.createElement('span');
      mark.className = 'ica-marker';
      mark.textContent = label+' · '+format(value);
      row.querySelector('.ica-marks').append(mark);
      row.classList.add('ica-selected');
    }
    byId('ica-guide-status').textContent = results.length
      ? results.map(({label,value})=>label+' '+format(value)+' · '+classifyICA(value).label).join(' | ')
      : 'Calcula el ICA para marcar su calificación.';
  }
  let mode = auditData.recommended?'audit':'full', sample = false;
  const options=Object.entries(auditData.panels).filter(([key])=>key!=='historico3'&&key!=='historico9').sort((a,b)=>a[1].inputs.length-b[1].inputs.length||a[0].localeCompare(b[0]));
  let selectedPanel=auditData.recommended||'panel11';
  const select=byId('audit-panel-select');
  options.forEach(([key,panel])=>{
    const option=document.createElement('option');option.value=key;
    option.textContent=panel.inputs.length+' medidos · estimar '+panel.outputs.map(p=>data.names[p].label).join(', ');
    select.append(option);
  });
  select.value=selectedPanel;
  const values = Object.fromEntries(data.order.map((p,i)=>[p,data.example.values[i]]));
  const fields = byId('fields');
  const panelKey=()=>mode==='three'||mode==='intensive'?'historico3':mode==='nine'?'historico9':selectedPanel;
  const active = ()=>mode==='full'?data.order:auditData.panels[panelKey()].inputs;
  const modes = [['full-mode','full'],['nine-mode','nine'],['three-mode','three'],['audit-mode','audit'],['intensive-mode','intensive']];
  const symbols = {DBO5:'DBO₅',OD:'OD',pH:'pH',P_total:'P',N_total:'N',As:'As',Hg:'Hg',Pb:'Pb',Zn:'Zn',Cu:'Cu',Coliformes:'CT',SST:'SST'};

  function renderParameterMap() {
    const measured = active();
    byId('panel-composition').textContent = measured.length+' medidos'+(measured.length<12?' · '+(12-measured.length)+' estimados':' · panel completo');
    byId('parameter-hint').textContent='Selecciona un parámetro para ver su origen o ir a su campo.';
    byId('parameter-map').replaceChildren(...data.order.map((p,index)=>{
      const isMeasured=measured.includes(p);
      const button=document.createElement('button');
      button.type='button';
      button.className='parameter-chip '+(isMeasured?'is-measured':'is-estimated');
      button.style.setProperty('--chip-order',index);
      button.setAttribute('aria-label',data.names[p].label+': '+(isMeasured?'medición de entrada, ir al campo':'valor estimado'));
      const symbol=document.createElement('strong'),label=document.createElement('span');
      symbol.textContent=symbols[p];label.textContent=data.names[p].label;
      button.append(symbol,label);
      button.addEventListener('click',()=>{
        byId('parameter-hint').textContent=isMeasured
          ? data.names[p].label+': ingresa el resultado medido en '+data.names[p].unit+'.'
          : data.names[p].label+': estimación exploratoria; el resultado muestra el método y su respaldo por concentración.';
        if (isMeasured) {
          const field=byId('value-'+p);
          field.focus({preventScroll:true});
          field.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
        }
      });
      return button;
    }));
  }

  function form() {
    for (const [id,name] of modes) byId(id).setAttribute('aria-pressed',String(mode===name));
    byId('audit-panel-picker').hidden=mode!=='audit';
    byId('intensive-settings').hidden=mode!=='intensive';
    byId('intensive-settings').disabled=mode!=='intensive';
    byId('context-fields').hidden=!byId('use-context').checked;
    byId('field-extras').hidden=!byId('use-field').checked;
    byId('field-temperature').required=mode==='intensive'&&byId('use-field').checked;
    byId('field-conductivity').required=mode==='intensive'&&byId('use-field').checked;
    byId('field-temperature').disabled=mode!=='intensive'||!byId('use-field').checked;
    byId('field-conductivity').disabled=mode!=='intensive'||!byId('use-field').checked;
    const panel=mode==='full'?null:auditData.panels[panelKey()];
    if(panel) byId('audit-panel-status').textContent='Salidas con apoyo en desarrollo y evaluación retrospectiva: '+panel.summary.supported_after_audit.length+' de '+panel.outputs.length+'. Este recuento no es una probabilidad de certeza.';
    byId('instructions').textContent = mode==='full'
      ? 'Ingresa las doce concentraciones para comparar la estimación de la ANN con la fórmula del ICA.'
      : mode==='intensive'?'Ingresa P total, N total y As. Se usan ensambles de tres ANN por salida, con un valor de referencia para Hg por falta de cuantificados de desarrollo. Puedes añadir punto, mes y dos mediciones de campo. Las mejoras son parciales.'
      : 'Ingresa '+active().length+' mediciones. Se estiman '+panel.outputs.length+' concentraciones con modelos elegidos por su error de concentración en desarrollo. El ICA calculado con ellas es orientativo.';
    fields.replaceChildren(...active().map(p=>{
      const div=document.createElement('div');
      div.className='field';
      div.innerHTML='<label></label><span class="unit"></span><input type="text" required autocomplete="off">';
      const input=div.querySelector('input');
      input.id='value-'+p;
      div.querySelector('label').htmlFor=input.id;
      div.querySelector('label').textContent=data.names[p].label;
      const unit=div.querySelector('.unit');
      unit.id='unit-'+p;
      unit.textContent=data.names[p].unit;
      input.setAttribute('aria-describedby',unit.id);
      input.inputMode='decimal';
      input.value=values[p];
      input.addEventListener('input',()=>{
        input.setCustomValidity('');
        values[p]=input.value;sample=false;
        byId('sample').textContent='';
        byId('result').innerHTML='<div class="result-empty">'+infoIcon+'Tus mediciones han cambiado.<br>Pulsa <strong>Calcular ICA</strong> para actualizar el resultado.</div>';
        markClassification();
      });
      return div;
    }));
    byId('sample').textContent = sample ? `Ejemplo histórico · ${data.example.point} · ${data.example.date} · resultados del laboratorio; <L se representa con L/2` : '';
    renderParameterMap();
  }

  function render() {
    markClassification();
    if (!byId('form').reportValidity()) return;
    const result=byId('result');
    const parsed=[];
    for(const p of active()) {
      try {
        const item=concentrationAPI.parseMeasurement(values[p]);
        if(p==='pH'&&(item.censored||item.value>14))throw new Error('Ingresa el pH medido entre 0 y 14.');
        parsed.push(item);
      } catch(error) {
        const input=byId('value-'+p);input.setCustomValidity(error.message);input.reportValidity();return;
      }
    }
    const inputs=parsed.map(x=>x.value);
    const metadata={point:Number(byId('context-point').value),month:Number(byId('context-month').value),temperature:Number(byId('field-temperature').value),conductivity:Number(byId('field-conductivity').value)};
    const withField=byId('use-field').checked,withContext=byId('use-context').checked;
    const modelResult=mode==='full'?formula(inputs):mode==='intensive'?predictIntensive(inputs,parsed.map(x=>x.censored),metadata,withField,withContext):predictAudited(panelKey(),inputs);
    const ica=modelResult.ica;
    if (!Number.isFinite(ica) || !Number.isFinite(modelResult.ica)) {
      result.textContent='Las concentraciones exceden el rango numérico del simulador.';
      return;
    }
    const ranges = mode==='full'?auditData.full_range:null;
    const outside = mode==='full'?active().filter((_,i)=>inputs[i]<ranges.min[i]||inputs[i]>ranges.max[i]):modelResult.outside;
    const category=classifyICA(ica),colors=scoreColors[category.key];
    result.style.setProperty('--score-color',colors[0]);
    result.style.setProperty('--score-soft',colors[1]);
    result.innerHTML=`<div class="result-head"><p class="eyebrow">RESULTADO DEL MONITOREO</p><span class="model-pill">${mode==='full'?'Fórmula de referencia':'Modelos por concentración + fórmula'}</span></div>
      <h3>${mode==='full'?'ICA calculado con doce mediciones':'ICA orientativo con '+modelResult.estimates.length+' concentraciones estimadas'}</h3>
      ${gauge(ica)}<div class="result-category"><span class="category-badge">${category.label}</span></div>
      <dl class="result-factors"><div><dt>Incumplimientos</dt><dd>${modelResult.count}<small> / 12</small></dd></div><div><dt>F1 y F2</dt><dd>${scoreFormat.format(modelResult.f1)}<small> %</small></dd></div><div><dt>F3</dt><dd>${scoreFormat.format(modelResult.f3)}<small> %</small></dd></div></dl>
      <p class="sub-result">${modelResult.count} de los doce parámetros exceden el ECA según los valores usados en la fórmula.</p>
      ${mode==='full'?`<div class="formula-comparison"><span>ANN inicial, como comparación</span><strong>${scoreFormat.format(predictFull(inputs))} <small>· ${classifyICA(predictFull(inputs)).label}</small></strong></div>`:''}
      ${sample?`<p class="small">ICA de referencia del ejemplo: ${scoreFormat.format(data.example.reference)}.</p>`:''}
      ${outside.length?`<div class="result-note range-note">${infoIcon}<span>Fuera del rango de entrenamiento: ${outside.map(p=>data.names[p]?.label||p).join(', ')}.</span></div>`:''}`;
    if (mode!=='full') {
      const dl=document.createElement('dl');
      dl.className='outputs';
      auditData.panels[panelKey()].outputs.forEach((p,i)=>{
        const label=document.createElement('dt'), value=document.createElement('dd');
        label.textContent=data.names[p].label;
        value.textContent=format(modelResult.estimates[i])+' '+data.names[p].unit;
        const q=modelResult.quality[i],detail=document.createElement('small');
        detail.className='estimate-quality '+(q.supported?'quality-supported':'quality-experimental');
        detail.textContent=(q.supported?'Apoyo histórico limitado':'Experimental, sin respaldo suficiente')+' · '+q.method+' · n cuantificados: '+q.nDevelopment+' desarrollo / '+q.nTest+' prueba.';
        value.append(detail);
        if(q.mae!==null){const error=document.createElement('small');error.className='estimate-detail';error.textContent='MAE retrospectivo: '+format(q.mae)+' '+data.names[p].unit+'.';value.append(error);}
        if(q.interval){const band=document.createElement('small');band.className='estimate-detail';band.textContent='Banda descriptiva de error: '+format(q.interval[0])+' a '+format(q.interval[1])+' '+data.names[p].unit+'; sin cobertura futura garantizada.';value.append(band);}
        if(q.networkRange){const spread=document.createElement('small');spread.className='estimate-detail';spread.textContent='Rango entre las tres redes: '+format(q.networkRange[0])+' a '+format(q.networkRange[1])+'; no es un intervalo de confianza.';value.append(spread);}
        dl.append(label,value);
      });
      const heading=document.createElement('h4');
      heading.className='outputs-heading';
      heading.textContent='Concentraciones estimadas';
      result.append(heading,dl);
      const warning=document.createElement('div');warning.className='result-note range-note';
      warning.textContent=(modelResult.experimental?'Una o más concentraciones no tienen respaldo suficiente para sustituir su medición. ':'Hay apoyo histórico en este panel, con validación futura pendiente. ')+(modelResult.sparse?'Combinación poco representada respecto a las campañas de desarrollo. ':'')+'Un ICA cercano no valida las concentraciones.';
      result.append(warning);
      if(mode==='three'||mode==='nine'||mode==='intensive') {
        const initial=mode==='nine'?predictNineLegacy(inputs):predictThreeLegacy(inputs);
        if(Number.isFinite(initial.ica)) {
          const details=document.createElement('details'),summary=document.createElement('summary'),description=document.createElement('p');
          summary.textContent='Comparar con la versión inicial';
          description.textContent='ICA de la versión inicial: '+scoreFormat.format(initial.ica)+'. La nueva selección prioriza las concentraciones y puede empeorar el error del índice. No hay una mejora uniforme de todas las salidas.';
          details.append(summary,description);
          const old=document.createElement('dl');old.className='outputs';
          auditData.panels[panelKey()].outputs.forEach((p,i)=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=data.names[p].label;dd.textContent=format(initial.estimates[i])+' '+data.names[p].unit;old.append(dt,dd);});
          details.append(old);result.append(details);
        }
      }
    }
    if(parsed.some(x=>x.censored)) {
      const variants=[.01,.5,1/Math.sqrt(2),.99].map(f=>parsed.map(x=>x.censored?x.limit*f:x.value));
      const scores=variants.map(v=>mode==='full'?formula(v).ica:mode==='intensive'?predictIntensive(v,parsed.map(x=>x.censored),metadata,withField,withContext).ica:predictAudited(panelKey(),v).ica);
      const notice=document.createElement('div');notice.className='result-note';
      notice.textContent='Entradas <L: se usó L/2. Sensibilidad exploratoria del ICA al variar esas entradas dentro de sus límites: '+scoreFormat.format(Math.min(...scores))+' a '+scoreFormat.format(Math.max(...scores))+'. No es un intervalo estadístico.';
      result.append(notice);
    }
    const note=document.createElement('div');
    note.className='result-note';
    note.innerHTML=infoIcon+'<span>'+(mode==='full'?'La ANN aproxima el ICA. El cálculo por fórmula con las doce mediciones es la referencia del panel parcial.':'La selección usa concentraciones cuantificadas y resultados censurados en campañas de desarrollo. La prueba es retrospectiva: no expresa un porcentaje de certeza.')+'</span>';
    result.append(note);
    const updated=document.createElement('div');
    updated.className='result-updated';
    updated.innerHTML='<svg aria-hidden="true" viewBox="0 0 20 20"><path d="m4 10 4 4 8-8"/></svg> Resultado actualizado · ICA-PE parcial';
    result.append(updated);
    result.classList.remove('result-enter');
    requestAnimationFrame(()=>result.classList.add('result-enter'));
    markClassification(mode==='full'
      ? [{label:'ICA por fórmula',value:ica},{label:'ICA ANN inicial',value:predictFull(inputs)}]
      : [{label:'ICA con estimaciones',value:ica}]);
  }

  function showExample() {
    data.order.forEach((p,i)=>{values[p]=globalThis.ICA_RETRAINED.example.originals[i]});
    byId('field-temperature').value=globalThis.ICA_RETRAINED.example.fields[0];byId('field-conductivity').value=globalThis.ICA_RETRAINED.example.fields[1];byId('context-point').value='2';byId('context-month').value='10';
    sample=true;form();render();
  }
  for (const [id,next] of modes) {
    byId(id).addEventListener('click',()=>{mode=next;form();render()});
  }
  select.addEventListener('change',()=>{selectedPanel=select.value;sample=false;form();render();});
  for(const id of ['use-context','use-field','context-point','context-month','field-temperature','field-conductivity'])byId(id).addEventListener('change',()=>{sample=false;form();render();});
  byId('example').addEventListener('click',showExample);
  byId('form').addEventListener('submit',event=>{
    event.preventDefault();render();
    if (window.matchMedia('(max-width: 760px)').matches && byId('result').querySelector('.gauge')) {
      byId('result').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
    }
  });
  showExample();

}
