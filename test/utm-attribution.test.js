import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script id="cg-attribution">([\s\S]*?)<\/script>/)[1];
const BASE = 'https://cg.leonardoames.com.br/';
const TRACKED = BASE + '?utm_source=facebook&utm_medium=Instagram_Feed&utm_campaign=Campanha%20CG%20%26%20Teste%2F1&utm_term=Conjunto+CG&utm_content=An%C3%BAncio+CG';
const NOW = 1_790_000_000_000;

function visit(url, storage = new Map(), now = NOW) {
    const window = { location: { href: url } };
    runInNewContext(source, {
        window,
        URL,
        Date: { now: () => now },
        sessionStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
        },
    });
    return window;
}

function saved(url, capturedAt = NOW) {
    return new Map([['cg-attribution', JSON.stringify({ url, capturedAt })]]);
}

test('preserva campanha, conjunto e anúncio ao retornar sem query na mesma sessão', () => {
    const storage = new Map();
    visit(TRACKED, storage);
    const returned = visit(BASE, storage, NOW + 60_000);
    const params = new URL(returned.cgAttributionUrl).searchParams;
    assert.equal(params.get('utm_campaign'), 'Campanha CG & Teste/1');
    assert.equal(params.get('utm_term'), 'Conjunto CG');
    assert.equal(params.get('utm_content'), 'Anúncio CG');
    assert.equal(params.get('utm_source'), 'facebook');
    assert.equal(params.get('utm_medium'), 'Instagram_Feed');
});

test('preserva entrada rastreada quando a URL é limpa após carregar a página', () => {
    const window = visit(TRACKED);
    window.location.href = BASE;
    assert.equal(new URL(window.cgAttributionUrl).searchParams.get('utm_campaign'), 'Campanha CG & Teste/1');
});

test('nova campanha substitui atribuição anterior sem misturar criativos', () => {
    const storage = saved(TRACKED);
    const next = BASE + '?utm_source=facebook&utm_campaign=Nova&utm_term=Outro&utm_content=Novo';
    visit(next, storage, NOW + 1_000);
    assert.equal(visit(BASE, storage, NOW + 2_000).cgAttributionUrl, next);
});

test('entrada parcial da bio não herda campanha ou conjunto do anúncio anterior', () => {
    const storage = saved(TRACKED);
    const bio = BASE + '?utm_source=ig&utm_medium=social&utm_content=link_in_bio';
    visit(bio, storage, NOW + 1_000);
    const params = new URL(visit(BASE, storage, NOW + 2_000).cgAttributionUrl).searchParams;
    assert.equal(params.get('utm_content'), 'link_in_bio');
    assert.equal(params.get('utm_campaign'), null);
    assert.equal(params.get('utm_term'), null);
});

test('não inventa campanha para primeira visita sem parâmetros', () => {
    assert.equal(visit(BASE).cgAttributionUrl, BASE);
});

test('ignora atribuição de sessão expirada ou com data futura', () => {
    assert.equal(visit(BASE, saved(TRACKED), NOW + 30 * 60_000).cgAttributionUrl, BASE);
    assert.equal(visit(BASE, saved(TRACKED, NOW + 1)).cgAttributionUrl, BASE);
});

test('não recupera URL de outro domínio ou sem rastreamento', () => {
    assert.equal(visit(BASE, saved('https://outro.example/?utm_campaign=Outra')).cgAttributionUrl, BASE);
    assert.equal(visit(BASE, saved(BASE)).cgAttributionUrl, BASE);
});

test('dados inválidos de storage não substituem URL da visita', () => {
    for (const value of ['{quebrado', 'null', '{"url":"invalida","capturedAt":1790000000000}', '{"url":"'+TRACKED+'","capturedAt":"1790000000000"}']) {
        assert.equal(visit(BASE, new Map([['cg-attribution', value]])).cgAttributionUrl, BASE);
    }
});

test('storage bloqueado mantém UTMs da entrada e não atribui campanha a visita sem query', () => {
    const blocked = { get() { throw new Error('SecurityError'); }, set() { throw new Error('SecurityError'); } };
    assert.equal(visit(TRACKED, blocked).cgAttributionUrl, TRACKED);
    assert.equal(visit(BASE, blocked).cgAttributionUrl, BASE);
});

test('query com valores UTM vazios não apaga última entrada rastreada', () => {
    const empty = BASE + '?utm_campaign=&utm_source=%20';
    assert.equal(visit(empty, saved(TRACKED), NOW + 1_000).cgAttributionUrl, TRACKED);
});
