const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function render(nome, cartela) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public/admin/painel.js'), 'utf8');
    const start = source.indexOf('    function criarVisualCartela(');
    const end = source.indexOf('    // ==========================================================', start);
    const html = [];
    const document = { createElement(tag) {
        return { tag, children: [], classes: [],
            classList: { add(...names) { this.owner.classes.push(...names); } },
            appendChild(child) { this.children.push(child); },
            set innerHTML(value) { html.push(value); },
            set textContent(value) { this.text = String(value); } };
    } };
    const create = document.createElement;
    document.createElement = tag => {
        const el = create(tag); el.classList.owner = el; return el;
    };
    const scope = { document }; vm.runInNewContext(source.slice(start, end), scope);
    return { root: scope.criarVisualCartela(cartela, nome), html };
}

test('nome, sorteio e ID com HTML permanecem texto e não entram no interpretador HTML', () => {
    const ataque = '<img src=x onerror="window.executou=true">';
    const { root, html } = render(ataque, { s_id: '<svg onload=alert(1)>', c_id: '</span><script>alert(1)</script>' });
    const header = root.children[0];
    assert.equal(header.children.length, 3);
    assert.equal(header.children[0].tag, 'span');
    assert.equal(header.children[0].text, ataque);
    assert.equal(header.children[1].text, 'Sorteio: #<svg onload=alert(1)>');
    assert.equal(header.children[2].text, 'ID: </span><script>alert(1)</script>');
    assert.ok(header.children.every(child => child.children.length === 0));
    assert.equal(html.length, 1); // Apenas o aviso fixo do rodapé usa HTML.
    assert.ok(html.every(value => !value.includes('onerror') && !value.includes('<script>')));
});

test('acentos, aspas e símbolos aparecem literalmente e a estrutura de impressão é preservada', () => {
    const nome = 'João D’Ávila & Ana "Silva" <família>';
    const data = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => i === 2 && j === 2 ? 'FREE' : i * 5 + j + 1));
    const { root, html } = render(nome, { s_id: 7072, c_id: 'abc123', data });
    assert.deepEqual(root.classes, ['mini-cartela']);
    assert.equal(root.children.length, 3);
    const [header, grid, footer] = root.children;
    assert.deepEqual(header.classes, ['mini-cartela-header']);
    assert.deepEqual(header.children[0].classes, ['nome-jogador']);
    assert.equal(header.children[0].text, nome);
    assert.equal(header.children[1].text, 'Sorteio: #7072');
    assert.equal(header.children[2].text, 'ID: abc123');
    assert.equal(grid.children.length, 25);
    assert.equal(grid.children[12].text, 'FREE');
    assert.ok(grid.children[12].classes.includes('free'));
    assert.deepEqual(footer.classes, ['mini-cartela-footer']);
    assert.ok(html[0].includes('WhatsApp 69 99908-3361'));
});

test('dados ausentes mantêm os indicadores anteriores', () => {
    const { root } = render(undefined, undefined);
    assert.equal(root.children[0].children[0].text, '');
    assert.equal(root.children[0].children[1].text, 'Sorteio: #?');
    assert.equal(root.children[0].children[2].text, 'ID: ?');
    assert.equal(root.children[1].children.length, 25);
});
