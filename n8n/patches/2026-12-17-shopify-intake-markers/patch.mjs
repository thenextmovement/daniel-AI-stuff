// Use a fresh workflow and the existing OPS Supabase HTTP credential reference.
export function patch(w, credentials) {
  if (w.id !== 'evaWllMchZnV4xTh' || !credentials?.httpHeaderAuth) throw Error('unexpected intake or connection');
  const get = name => w.nodes.find(n => n.name === name);
  const merge = 'Merge Shopify Customer Tax Settings';
  const create = 'Create or Replay BillingCase';
  const normalize = get('Normalize Unseen Shopify Orders');
  const mark = get('Mark Shopify Order Ingested');
  function insert(source, target, id, name, position, rpc, jsonBody) {
    const edges = w.connections[source].main[0];
    if (get(name) || edges.length !== 1 || edges[0].node !== target.name) throw Error('unexpected intake wiring');
    w.nodes.push({
      id, name, position, type:'n8n-nodes-base.httpRequest', typeVersion:4.3,
      credentials, retryOnFail:true, maxTries:3, waitBetweenTries:2000,
      parameters:{
        method:'POST', url:'https://klibiejfisijpagzkxls.supabase.co/rest/v1/rpc/' + rpc,
        authentication:'genericCredentialType', genericAuthType:'httpHeaderAuth',
        sendBody:true, specifyBody:'json', jsonBody,
        options:{timeout:10000,response:{response:{fullResponse:true,responseFormat:'json'}}}
      }
    });
    w.connections[name] = {main:[edges]};
    w.connections[source].main[0] = [{node:name,type:'main',index:0}];
  }
  insert(merge, normalize, 'shopify-marker-read', 'Read Durable Shopify Markers', [-440,180],
    'billing_read_shopify_markers', "={{ JSON.stringify({p_ids: $json.orders.map(o => String(o.id || ''))}) }}");
  insert(create, mark, 'shopify-marker-write', 'Persist Confirmed Shopify Marker', [80,-200],
    'billing_complete_shopify_marker', "={{ JSON.stringify({p_fingerprint: $json.body?.ok === true && $json.body.billingCase?.id && !$json.body.billingCase.conflict ? $('Validate and Prepare BillingCase').item.json.fingerprint : null}) }}");
  const original = normalize.parameters.jsCode;
  const start = original.indexOf('const state = $getWorkflowStaticData');
  if (start < 0 || !original.includes('state.completed[fingerprint]')) throw Error('unexpected normalizer');
  // Merge for this batch only. Never write a stale copy back to workflow static data.
  normalize.parameters.jsCode = `const orders = $('Merge Shopify Customer Tax Settings').first().json.orders;
const restored = $input.first().json.body?.completed;
if (!restored || typeof restored !== 'object' || Array.isArray(restored)) throw Error('invalid_shopify_marker_lookup');
` + original.slice(start)
    .replace('state.completed = state.completed || {};', 'const completed = {...restored, ...state.completed};')
    .replaceAll('state.completed[', 'completed[');
  const before = mark.parameters.jsCode;
  if (!before.includes('const state=') || !before.includes('response:$json.body??$json')) throw Error('unexpected marker');
  mark.parameters.jsCode = before.replace('const state=', "if($json.body?.completed!==prepared.fingerprint) throw Error('unconfirmed_shopify_marker');const state=")
    .replace('response:$json.body??$json', "response:$('Create or Replay BillingCase').item.json.body");
  return w;
}
