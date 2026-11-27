# Anormais FPS

FPS/TPS online na "Vila Bambu" (vila oriental com templo, pavilhões, lago, colinas e pagode).
Roda no navegador (Three.js) com servidor Node.js (WebSocket).

## Controles

WASD andar · Mouse mirar · Clique atirar · Botão direito mira/zoom · Shift correr · Espaço pular ·
R recarregar · G granada · 1–5 ou rodinha trocar arma · V 1ª/3ª pessoa · Tab placar · Esc soltar mouse.
Se o navegador não deixar travar o mouse: arraste com o mouse ou use as setas para girar a câmera.

Armas: Fuzil AR, Submetralhadora, Escopeta (9 chumbos), Sniper (luneta), Pistola + 3 granadas.
Vida 100 + escudo 100 (recarrega após 5 s sem levar dano).

## Rodar local

```powershell
npm install
npm start
```

Abra http://localhost:3000. Outros PCs na mesma rede: `http://IP-DO-SEU-PC:3000`.

## Testes

```powershell
npm test
```

Cobre: geração do mundo, colisão (parede, porta, tunelamento, chão), raycast, dano/headshot, fire rate,
recarga, anti-teleporte, anti-tiro-falso, lag compensation, bots, mensagens malformadas, segurança de caminhos
do servidor e uma partida real com 2 clientes WebSocket.

## Estrutura

- `shared/world.js` — ilha determinística (terreno, vila, casas, caixotes, árvores), física e raycast. Usado pelo cliente e servidor.
- `shared/weapons.js` — armas (Rifle Tubarão, Pistola Coral, Sniper Orca).
- `server/game.js` — regras autoritativas: tiros, dano, munição, respawn, bots, validação de movimento.
- `server/server.js` — HTTP + WebSocket na mesma porta (`PORT`, `SEED` por variável de ambiente).
- `client/` — render, controles, HUD, golfinho 3D (`dolphin.js`), sons sintetizados.

## Colocar online (Render.com, grátis)

1. Suba esta pasta para um repositório no GitHub.
2. No Render: New → Web Service → conecte o repositório.
3. Build: `npm install` · Start: `npm start`.
4. Compartilhe o link `https://SEU-APP.onrender.com`.

O plano grátis dorme quando ninguém joga; o primeiro acesso demora ~1 min para acordar.
