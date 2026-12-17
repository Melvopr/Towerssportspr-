const studioOrigin = 'https://melvopr.github.io';
const soundza = 'https://api.soundza.com/v1/music';
const jobPattern = /^[a-zA-Z0-9_-]{1,120}$/;

function json(body, status = 200, extra = {}) {
  return Response.json(body, {status, headers: {
    'Access-Control-Allow-Origin': studioOrigin,
    'Cache-Control': 'no-store',
    ...extra
  }});
}

function sameToken(received, expected) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= received.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return difference === 0;
}

function jobFrom(data) {
  if (typeof data.poll_url === 'string') {
    const poll = new URL(data.poll_url, soundza);
    const candidate = poll.pathname.split('/').at(-1);
    if (poll.origin === new URL(soundza).origin && jobPattern.test(candidate)) return candidate;
  }
  return [data.job_id, data.id].find(id => typeof id === 'string' && jobPattern.test(id));
}

function audioUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function statusOf(data) {
  const take = [data.result?.takes?.[0], data.takes?.[0], data.result, data.track, data]
    .find(item => audioUrl(item?.url));
  if (take) return {status:'succeeded', wav:audioUrl(take.url), preview:audioUrl(take.preview_url)};
  if (['failed','canceled','cancelled','error'].includes(data.status)) return {status:'failed'};
  return {status:'pending'};
}

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (origin && origin !== studioOrigin) return json({error:'Origen no autorizado.'},403);
    if (request.method === 'OPTIONS') {
      return new Response(null, {status:204, headers:{
        'Access-Control-Allow-Origin':studioOrigin,
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'Authorization, Content-Type',
        'Access-Control-Max-Age':'600'
      }});
    }
    const ready = Boolean(env.SOUNDZA_API_KEY && env.STUDIO_ACCESS_TOKEN);
    if (pathname === '/health' && request.method === 'GET') return json({provider:'soundza',ready});
    if (!ready) return json({error:'La conexión privada de Soundza está pendiente.'},503);
    const token = request.headers.get('Authorization') || '';
    if (!sameToken(token, 'Bearer '+env.STUDIO_ACCESS_TOKEN)) return json({error:'Código de acceso incorrecto.'},401);

    let url = soundza;
    const options = {headers:{Authorization:'Bearer '+env.SOUNDZA_API_KEY},redirect:'error'};
    if (pathname === '/music' && request.method === 'POST') {
      let input;
      try { input=await request.json(); } catch { return json({error:'Solicitud inválida.'},400); }
      const description=String(input?.description??'').trim();
      const duration=Number(input?.duration);
      if (!description || description.length>200 || ![15,30,60].includes(duration)) {
        return json({error:'Describe la música en hasta 200 caracteres y elige una duración.'},400);
      }
      options.method='POST';
      options.headers['Content-Type']='application/json';
      options.body=JSON.stringify({description,duration_seconds:duration,model:'stable',looping:false,use_case:'stream'});
    } else {
      const job=pathname.match(/^\/music\/([a-zA-Z0-9_-]{1,120})$/)?.[1];
      if (request.method !== 'GET' || !job) return json({error:'Ruta no disponible.'},404);
      url+= '/'+job;
    }
    try {
      const upstream=await fetch(url,options);
      if (upstream.status===429 || upstream.status===503) {
        return json({error:'Soundza está ocupado o alcanzó el límite. Intenta más tarde.'},upstream.status);
      }
      if (!upstream.ok) return json({error:'Soundza rechazó la solicitud.'},502);
      const data=await upstream.json();
      const result=statusOf(data);
      if (options.method==='POST' && result.status==='pending') {
        const job=jobFrom(data);
        if (!job) return json({error:'Soundza no devolvió un trabajo válido.'},502);
        return json({...result,job},202);
      }
      return json(result);
    } catch {
      return json({error:'No se pudo completar la conexión con Soundza.'},502);
    }
  }
};
