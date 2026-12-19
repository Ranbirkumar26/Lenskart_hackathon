// The diagram uses the actual compiled graph structure. Expose node IDs and edges only.
import {storeGraph} from '../lib/storeGraph.js';
import {checkGraph} from '../lib/checkGraph.js';
import {askGraph} from '../lib/askGraph.js';

export function topology() {
  return Object.fromEntries(Object.entries({store:storeGraph,packing:checkGraph,help:askGraph}).map(([id,graph])=>{
    const {nodes,edges}=graph.getGraph();
    return [id,{nodes:Object.keys(nodes).filter(key=>!key.startsWith('__')),
      edges:edges.filter(edge=>!edge.source.startsWith('__') && !edge.target.startsWith('__'))
        .map(({source,target,conditional})=>[source,target,conditional])}];
  }));
}
export default function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'GET only'});
  res.status(200).json({revision:process.env.VERCEL_GIT_COMMIT_SHA?.slice(0,7)||null,graphs:topology()});
}
