/* Inferencia reproducible; no modifica los modelos históricos. */
(function (root) {
  'use strict';
  const dataset=()=>root.ICA_CONCENTRATIONS;
  function infer(model,all) {
    if(model.kind==='median')return model.values.slice();
    if(model.kind==='separate')return model.models.map(m=>infer(m,all)[0]);
    const p=model.prep;
    const x=p.inp.map((j,i)=>(Math.log1p(all[j]/p.xu[i])-p.xmean[i])/p.xscale[i]);
    let y;
    if(model.kind==='ann') {
      let z=x;
      model.layers.forEach((layer,index)=>{z=layer.w.map((w,j)=>w.reduce((s,v,k)=>s+v*z[k],layer.b[j]));if(index===0)z=z.map(Math.tanh);});
      y=z.slice(0,p.mis.length);
    } else if(model.kind==='ridge') {
      y=model.w.map((w,j)=>w.reduce((s,v,k)=>s+v*x[k],model.b[j]));
    } else if(model.kind==='trees') {
      y=Array(p.mis.length).fill(0);
      const treeX=x.map(Math.fround); // sklearn convierte las entradas de árboles a float32.
      for(const t of model.trees) {
        let i=0;
        while(t.left[i]!==-1)i=treeX[t.feature[i]]<=t.threshold[i]?t.left[i]:t.right[i];
        t.value[i].forEach((v,j)=>{y[j]+=v/model.trees.length;});
      }
    } else throw new Error('Modelo desconocido.');
    return y.map((v,j)=>{
      const r=p.yu[j]*Math.exp(Math.max(-30,Math.min(16,v*p.yscale[j]+p.ymean[j])));
      return dataset().order[p.mis[j]]==='pH'?Math.max(0,Math.min(14,r)):r;
    });
  }
  function parseMeasurement(raw) {
    const text=String(raw).trim().replace(',','.');
    const censored=/^</.test(text);
    const s=censored?text.slice(1).trim():text;
    if(!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))throw new Error('Usa un número no negativo o <L, por ejemplo <0,01.');
    const v=Number(s);
    if(!Number.isFinite(v)||v<0||(censored&&v===0))throw new Error('La medición o el límite no es válido.');
    return {value:censored?v/2:v,censored,limit:censored?v:null};
  }
  function predictPanel(name,inputs) {
    const db=dataset(),panel=db.panels[name];
    if(!panel||inputs.length!==panel.inputs.length||inputs.some(v=>!Number.isFinite(v)||v<0))throw new Error('Entradas inválidas para el panel.');
    const all=Array(12).fill(0);panel.inputs.forEach((p,i)=>{all[db.order.indexOf(p)]=inputs[i];});
    const cache={};for(const key of new Set(panel.choices))cache[key]=infer(panel.models[key],all);
    const estimates=panel.choices.map((m,j)=>cache[m][j]);
    panel.outputs.forEach((p,i)=>{all[db.order.indexOf(p)]=estimates[i];});
    const summary=panel.summary;
    const outside=panel.inputs.filter((p,i)=>inputs[i]<summary.input_min[i]||inputs[i]>summary.input_max[i]);
    const dom=summary.domain;
    const z=inputs.map((v,i)=>(Math.log1p(v/dom.units[i])-dom.mean[i])/dom.scale[i]);
    const distance=Math.min(...dom.reference.map(row=>Math.sqrt(row.reduce((s,v,i)=>s+(v-z[i])**2,0)/z.length)));
    const sparse=distance>dom.distance95;
    const quality=panel.outputs.map((p,j)=>{
      const dev=summary.development[j],test=summary.test[j],supported=summary.supported_after_audit.includes(p);
      const band=dev.Banda_log90;
      let interval=band===null?null:[estimates[j]*Math.exp(-band),estimates[j]*Math.exp(band)];
      if(interval&&p==='pH')interval=interval.map(v=>Math.max(0,Math.min(14,v)));
      return {parameter:p,method:panel.choices[j],supported:supported&&!outside.length&&!sparse,developmentSupported:supported,nDevelopment:dev.N_cuantificados,nTest:test.N_cuantificados,mae:test.MAE,skill:test.Skill_MAE,compatibility:test.Compatibilidad,interval};
    });
    return {all,estimates,quality,outside,sparse,distance,experimental:quality.some(q=>!q.supported),panel:name};
  }
  root.ICAConcentrations={predictPanel,parseMeasurement};
  if(typeof module!=='undefined')module.exports=root.ICAConcentrations;
})(globalThis);
