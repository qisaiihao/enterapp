const clone = value => structuredClone(value);
const field = (value, key) => key.split('.').reduce((row, part) => Array.isArray(row) ? row.map(item => item && item[part]) : row && row[part], value);
function literal(value) {
  if (Object.prototype.toString.call(value) === '[object RegExp]') return { $regex: value.source, $options: value.flags };
  if (value && value.operator && Array.isArray(value.operands)) {
    const op = value.operator === 'neq' ? 'ne' : value.operator;
    return { ['$' + op]: literal(['and', 'or', 'nor', 'in', 'nin', 'all'].includes(op) ? value.operands : value.operands[0]) };
  }
  if (Array.isArray(value)) return value.map(literal);
  if (value && typeof value === 'object' && !(value instanceof Date)) return Object.fromEntries(Object.entries(value).map(([k,v]) => [k,literal(v)]));
  return value;
}
function expr(value, row, vars = {}) {
  if (typeof value === 'string' && value.startsWith('$$')) return vars[value.slice(2)];
  if (typeof value === 'string' && value.startsWith('$')) return field(row, value.slice(1));
  if (Array.isArray(value)) return value.map(item => expr(item,row,vars));
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const [op, args] = Object.entries(value)[0] || [];
  const values = Array.isArray(args) ? args.map(item => expr(item,row,vars)) : [];
  if (op === '$ifNull') return values[0] == null ? values[1] : values[0];
  if (op === '$add') {
    const total = values.reduce((sum, item) => sum + Number(item), 0);
    return values.some(item => item instanceof Date) ? new Date(total) : total;
  }
  if (op === '$eq') return values[0] === values[1];
  if (op === '$ne') return values[0] !== values[1];
  if (op === '$gt') return values[0] > values[1];
  if (op === '$and') return values.every(Boolean);
  if (op === '$or') return values.some(Boolean);
  if (op === '$cond') return values[0] ? values[1] : values[2];
  if (op === '$arrayElemAt') return (values[0] || [])[values[1]];
  if (op === '$size') return expr(args,row,vars).length;
  throw Error('Unsupported test expression: ' + JSON.stringify(value));
}
function matches(row, input, vars = {}) {
  const query = literal(input);
  return Object.entries(query).every(([key, expected]) => {
    if (key === '$and') return expected.every(item => matches(row,item,vars));
    if (key === '$or') return expected.some(item => matches(row,item,vars));
    if (key === '$nor') return !expected.some(item => matches(row,item,vars));
    if (key === '$expr') return expr(expected,row,vars);
    const actual = field(row,key);
    if (expected instanceof Date) return +actual === +expected;
    if (!expected || typeof expected !== 'object') return Array.isArray(actual) ? actual.includes(expected) : actual === expected;
    return Object.entries(expected).every(([op,value]) => {
      if (op === '$regex') {
        const re = new RegExp(value, expected.$options || '');
        return Array.isArray(actual)
          ? actual.some(item => typeof item === 'string' && re.test(item))
          : typeof actual === 'string' && re.test(actual);
      }
      if (op === '$options') return true;
      if (op === '$eq') return actual === value;
      if (op === '$ne') return actual !== value;
      if (op === '$exists') return (actual !== undefined) === value;
      if (op === '$in') return value.includes(actual);
      if (op === '$nin') return !value.includes(actual);
      if (op === '$gt') return actual > value;
      if (op === '$gte') return actual >= value;
      if (op === '$lt') return actual < value;
      if (op === '$lte') return actual <= value;
      throw Error('Unsupported test predicate: ' + op);
    });
  });
}
function project(row, fields) {
  if (!Object.values(fields).some(v => v !== false && v !== 0)) {
    const out={...row}; for (const key of Object.keys(fields)) delete out[key]; return out;
  }
  const out = {};
  if (fields._id !== false && fields._id !== 0 && row._id) out._id=row._id;
  for (const [key,value] of Object.entries(fields)) {
    if (value === true || value === 1) { if(row[key] !== undefined)out[key]=row[key]; }
    else if (value !== false && value !== 0) out[key]=expr(value,row);
  }
  return out;
}
function memoryDb(initial, command, options = {}) {
  const tables = clone(initial), calls = [];
  let sequence=0;
  const db={command, RegExp:({regexp,options=''})=>({$regex:regexp,$options:options}), serverDate:()=>new Date(), collection(name) {
    tables[name] ||= [];
    function query(state={}) {
      const selected=()=>tables[name].filter(row=>matches(row,state.filter || {})).slice().sort((a,b)=> {
        for (const [key, order] of state.sort || []) {
          const left = a[key] instanceof Date ? +a[key] : a[key];
          const right = b[key] instanceof Date ? +b[key] : b[key];
          if (left !== right) return (left > right ? 1 : -1) * (order === 'desc' ? -1 : 1);
        }
        return 0;
      }).slice(state.skip || 0,(state.skip || 0)+(state.limit || Infinity));
      const q={
        where(filter){return query({...state,filter});},
        doc(id){return query({...state,id,filter:{_id:id}});},
        orderBy(key,order){return query({...state,sort:[...(state.sort||[]),[key,order]]});},
        limit(limit){return query({...state,limit});}, skip(skip){return query({...state,skip});}, field(fields){return query({...state,fields});},
        async get(){calls.push({name,op:'get'});const rows=selected().map(row=>state.fields?project(row,state.fields):clone(row));return {data:state.id?(rows[0]||null):rows};},
        async count(){calls.push({name,op:'count'});return {total:selected().length};},
        async add({data}){options.beforeWrite?.({name,op:'add',data});calls.push({name,op:'add'});const _id=data._id||'new-'+(++sequence);if(tables[name].some(row=>row._id===_id))throw Error('duplicate key');tables[name].push({...clone(data),_id});return {_id};},
        async set({data}){options.beforeWrite?.({name,op:'set',data});calls.push({name,op:'set'});if(!state.id)throw Error('set requires document id');const index=tables[name].findIndex(row=>row._id===state.id);const row={...clone(data),_id:state.id};if(index<0)tables[name].push(row);else tables[name][index]=row;return {_id:state.id};},
        async update({data}){options.beforeWrite?.({name,op:'update',data});calls.push({name,op:'update'});const rows=selected();for(const row of rows)for(const [key,value]of Object.entries(data)){
          if(value && value.operator==='set')row[key]=clone(value.operands[0]);
          else if(value && value.operator==='remove')delete row[key];else if(value && value.operator==='inc')row[key]=(row[key]||0)+value.operands[0];else row[key]=clone(value);
        }return {stats:{updated:rows.length}};},
        async remove(){const rows=selected();tables[name]=tables[name].filter(row=>!rows.includes(row));return {stats:{removed:rows.length}};},
        aggregate(){return aggregate([]);}
      };
      return q;
    }
    function aggregate(stages){
      const a={async end(){calls.push({name,op:'aggregate',stages});options.beforeAggregate?.({name,stages});let rows=clone(tables[name]);for(const [op,value]of stages){
        if(op==='match')rows=rows.filter(row=>matches(row,value));
        else if(op==='skip')rows=rows.slice(value);
        else if(op==='limit')rows=rows.slice(0,value);
        else if(op==='sample') {
          const random = options.random || Math.random;
          for(let index=rows.length-1;index>0;index--){const next=Math.floor(random()*(index+1));[rows[index],rows[next]]=[rows[next],rows[index]];}
          rows=rows.slice(0,value.size);
        }
        else if(op==='sort')rows.sort((a,b)=>{for(const [key,direction]of Object.entries(value)){const left=a[key] instanceof Date?+a[key]:a[key],right=b[key] instanceof Date?+b[key]:b[key];if(left!==right)return (left>right?1:-1)*direction;}return 0;});
        else if(op==='addFields')rows=rows.map(row=>({...row,...Object.fromEntries(Object.entries(value).map(([k,v])=>[k,expr(v,row)]))}));
        else if(op==='group' && value._id===null && value.ids?.$push) {
          rows=rows.length ? [{_id:null,ids:rows.map(row=>expr(value.ids.$push,row))}] : [];
        }
        else if(op==='group' && (value.count?.$sum===1 || value.lastPostTime?.$max)) {
          const groups=new Map();
          for(const row of rows) {
            const key=expr(value._id,row);
            const group=groups.get(key) || { _id:key };
            if(value.count) group.count=(group.count || 0)+1;
            else {
              const time=expr(value.lastPostTime.$max,row);
              if(!group.lastPostTime || time>group.lastPostTime) group.lastPostTime=time;
            }
            groups.set(key,group);
          }
          rows=[...groups.values()];
          if(!stages.some(([op])=>op==='limit')) rows=rows.slice(0,20);
        }
        else if(op==='project')rows=rows.map(row=>project(row,value));
        else if(op==='lookup')rows=rows.map(row=>{
          const vars=Object.fromEntries(Object.entries(value.let || {}).map(([key,item])=>[key,expr(item,row)]));
          let joined=clone(tables[value.from] || []);
          for(const stage of value.pipeline || []){
            if(stage.$match)joined=joined.filter(item=>matches(item,stage.$match,vars));
            else if(stage.$sort)joined.sort((a,b)=>{for(const [key,direction] of Object.entries(stage.$sort)){
              if(a[key] > b[key]) return direction;
              if(a[key] < b[key]) return -direction;
            }return 0;});
            else if(stage.$skip!==undefined)joined=joined.slice(stage.$skip);
            else if(stage.$addFields)joined=joined.map(row=>({...row,...Object.fromEntries(Object.entries(stage.$addFields).map(([k,v])=>[k,expr(v,row)]))}));
            else if(stage.$limit!==undefined)joined=joined.slice(0,stage.$limit);
            else if(stage.$project)joined=joined.map(item=>project(item,stage.$project));
            else throw Error('Unsupported lookup stage: '+JSON.stringify(stage));
          }
          return {...row,[value.as]:joined};
        });
        else if(op==='count')rows=[{[value]:rows.length}];
        else throw Error('Unsupported memory stage: '+op);
      }return {list:rows};}};
      for(const key of ['match','sort','skip','limit','sample','project','addFields','lookup','count','group'])a[key]=value=>aggregate([...stages,[key,value]]);
      return a;
    }
    return query();
  }};
  // Serialize commits like conflicting production transactions. A failed callback
  // restores only participating collections. Concurrent notification writes use the outer database.
  let transactionTail = Promise.resolve();
  db.runTransaction = callback => {
    const result = transactionTail.then(async () => {
      const saved = new Map();
      const tx = { ...db, collection(name) {
        if (!saved.has(name)) saved.set(name, clone(tables[name] || []));
        return db.collection(name);
      } };
      try { return await callback(tx); }
      catch (error) {
        for (const [name, rows] of saved) tables[name] = rows;
        throw error;
      }
    });
    transactionTail = result.catch(() => {});
    return result;
  };
  return {db,tables,calls};
}
module.exports={matches,expr,literal,memoryDb};
