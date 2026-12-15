const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { intervaloDiaPortoVelho } = require('../lib/periodo-financeiro');

function conferir(agora, inicio, fim) {
    const p = intervaloDiaPortoVelho(new Date(agora));
    assert.equal(p.inicio.toISOString(),inicio);
    assert.equal(p.fimExclusivo.toISOString(),fim);
}
test('dia financeiro começa às 00h de Porto Velho, equivalente a 04h UTC',()=>{
    conferir('2026-12-15T15:00:00Z','2026-12-15T04:00:00.000Z','2026-12-16T04:00:00.000Z');
});
test('antes de 04h UTC ainda pertence ao dia anterior em Porto Velho',()=>{
    conferir('2026-12-15T03:59:59.999Z','2026-12-14T04:00:00.000Z','2026-12-15T04:00:00.000Z');
    conferir('2026-12-15T04:00:00.000Z','2026-12-15T04:00:00.000Z','2026-12-16T04:00:00.000Z');
});
test('viradas de mês, ano e fevereiro bissexto mantêm datas corretas',()=>{
    conferir('2027-01-01T03:59:59Z','2026-12-31T04:00:00.000Z','2027-01-01T04:00:00.000Z');
    conferir('2028-03-01T03:59:59Z','2028-02-29T04:00:00.000Z','2028-03-01T04:00:00.000Z');
    conferir('2027-03-01T03:59:59Z','2027-02-28T04:00:00.000Z','2027-03-01T04:00:00.000Z');
});
test('resultado independe do fuso configurado no servidor',()=>{
    const anterior=process.env.TZ;
    try {
        for(const tz of ['UTC','Europe/Berlin','America/Sao_Paulo','Asia/Tokyo']) {
            process.env.TZ=tz;
            conferir('2026-12-15T02:00:00Z','2026-12-14T04:00:00.000Z','2026-12-15T04:00:00.000Z');
        }
    } finally {
        if(anterior===undefined) delete process.env.TZ;
        else process.env.TZ=anterior;
    }
});
test('datas inválidas são rejeitadas',()=>{
    for(const input of [new Date('invalid'),null,'2026-12-15']) {
        assert.throws(()=>intervaloDiaPortoVelho(input),/Data inválida/);
    }
});
test('relatório inclui meia-noite e último milissegundo e exclui dia anterior e seguinte',async()=>{
    const source=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
    const fn=source.slice(source.indexOf('async function getAdminStatusData()'),source.indexOf('// Loop Principal'));
    const sales=[
        { timestamp:new Date('2026-12-15T03:59:59.999Z'),valor_total:100 },
        { timestamp:new Date('2026-12-15T04:00:00.000Z'),valor_total:10 },
        { timestamp:new Date('2026-12-16T03:59:59.999Z'),valor_total:20 },
        { timestamp:new Date('2026-12-16T04:00:00.000Z'),valor_total:200 }
    ];
    let queries=0, filter;
    const ctx={ gestorMeta:{status:async()=>({})}, PROXIMO_ALVO_LINHA_GLOBAL:400,
        sorteioEspecialEmAndamento:false,SORTEIO_ESPECIAL_DATAHORA:'',numeroDoSorteio:500,
        estadoJogo:'ESPERANDO',tempoRestante:20,getContagemJogadores:()=>({reais:2}),
        intervaloDiaPortoVelho:()=>intervaloDiaPortoVelho(new Date('2026-12-15T12:00:00Z')),console,
        Venda:{countDocuments:async()=>0, aggregate:async pipeline=>{
            if(queries++===0) return [{qtd:13,total:65}];
            filter=pipeline[0].$match.timestamp;
            const total=sales.filter(v=>v.timestamp>=filter.$gte&&v.timestamp<filter.$lt)
                .reduce((n,v)=>n+v.valor_total,0);
            return [{total}];
        }}
    };
    vm.runInNewContext(fn,ctx);
    const result=await ctx.getAdminStatusData();
    assert.equal(result.receitaDoDia,30);
    assert.equal(result.vendasProximoSorteio.qtd_cartelas,13);
    assert.equal(result.vendasProximoSorteio.valor_total,65);
    assert.equal(filter.$lte,undefined);
    assert.equal(filter.$lt.toISOString(),'2026-12-16T04:00:00.000Z');
});

