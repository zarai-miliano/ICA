(function(root){
  'use strict';
  function infer(model,values,flags,metadata){
    if(model.kind==='median')return {value:model.value,networks:[model.value,model.value,model.value]};
    const p=model.prep,raw=p.inputs.map(j=>j===2?values[j]:Math.log1p(values[j]/p.units[j]));
    const x=raw.map((v,i)=>(v-p.xmean[i])/p.xscale[i]).concat(p.inputs.map(j=>flags[j]?1:0));
    if(p.field_prep){const fp=p.field_prep;const f=[metadata.temperature,metadata.conductivity],missing=f.map(v=>v===null||v===undefined||!Number.isFinite(v));x.push(...f.map((v,i)=>((missing[i]?fp.median[i]:v)-fp.mean[i])/fp.scale[i]),...missing.map(Number));}
    if(p.context){
      const point=Number(metadata.point),month=Number(metadata.month);
      if(!Number.isInteger(point)||point<1||point>10||!Number.isInteger(month)||month<1||month>12)throw new Error('Selecciona el punto y el mes de muestreo.');
      x.push(...Array.from({length:10},(_,i)=>Number(i===point-1)),Math.sin(2*Math.PI*(month-1)/12),Math.cos(2*Math.PI*(month-1)/12));
    }
    const networks=model.w1.map((weights,s)=>{
      const h=weights.map((w,j)=>{const z=w.reduce((t,v,i)=>t+v*x[i],model.b1[s][j]);return model.activation==='tanh'?Math.tanh(z):Math.max(0,z);});
      const z=h.reduce((t,v,i)=>t+v*model.w2[s][i],model.bias[s])+model.skip[s].reduce((t,v,i)=>t+v*x[i],0);
      const log=z*model.yscale+model.ymean;
      return model.parameter==='pH'?Math.max(0,Math.min(14,log)):model.unit*Math.expm1(Math.max(0,Math.min(12,log)));
    });
    return {value:networks.reduce((s,v)=>s+v,0)/networks.length,networks};
  }
  function predict(bundleName,values,flags,metadata={}){
    const db=root.ICA_RETRAINED,bundle=db.bundles[bundleName];
    if(!bundle||values.length!==12||values.some(v=>!Number.isFinite(v)||v<0))throw new Error('Datos inválidos para la ANN reentrenada.');
    flags=flags||Array(12).fill(false);const all=values.slice(),results=bundle.models.map(model=>infer(model,values,flags,metadata));
    bundle.outputs.forEach((p,i)=>{all[db.order.indexOf(p)]=results[i].value;});
    const outside=new Set();
    for(const model of bundle.models){
      if(model.kind==='median')continue;
      for(const p of bundle.inputs){if(bundle.panel==='once'&&p===model.parameter)continue;const j=db.order.indexOf(p);if(values[j]<model.min[j]||values[j]>model.max[j])outside.add(p);}
      if(model.prep.field_prep){[metadata.temperature,metadata.conductivity].forEach((v,j)=>{if(Number.isFinite(v)&&(v<model.field_min[j]||v>model.field_max[j]))outside.add(j===0?'Temperatura':'Conductividad');});}
    }
    const quality=bundle.models.map((m,i)=>({parameter:m.parameter,method:m.kind==='median'?'Mediana: sin cuantificados de desarrollo':'ANN · ensamble de 3 redes',supported:false,nDevelopment:m.quality.nDevelopment,nTest:m.quality.nTest,mae:m.quality.mae,compatibility:m.quality.compatibility,interval:null,networkRange:m.kind==='median'?null:[Math.min(...results[i].networks),Math.max(...results[i].networks)]}));
    return {all,estimates:results.map(r=>r.value),quality,outside:[...outside],sparse:false,experimental:true,panel:bundleName};
  }
  root.ICARetrained={predict,infer};if(typeof module!=='undefined')module.exports=root.ICARetrained;
})(globalThis);
