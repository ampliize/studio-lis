# Tutorial: instalar o app Studio Lis (iPhone e Android)

**Ideia.** O ícone do arco "LC" é o fio do vídeo: abre sozinho, "cai" na tela de início de cada celular depois da instalação e fecha o filme. Dentro dos aparelhos aparece a tela de login real do CRM. Um toque dourado mostra onde a Lis deve tocar, e a câmera aproxima de cada botão.

**Formato.** 1080x1920, 30 fps, 47,1 s, com narração em PT-BR feita no ElevenLabs (voz "Vitoria - Brazilian Female Narration", modelo eleven_v4, 583 créditos, arquivo `audio/vo.mp3`). `audio/build_mix.py` corta a voz por frase, usando o tempo de cada palavra, e coloca cada frase no passo dela. Por baixo ficam toques sintéticos, um "plim" quando o ícone chega e um pad bem baixo. Para a última fala caber, o final ficou ~2,5 s mais longo.

## Batidas (o que cada uma faz a Lis entender)
| s | Batida | A Lis entende |
|---|---|---|
| 0-3,7 | Ícone + "O Studio no seu celular, como um app." | que existe um app dela |
| 3,7-5,2 | "No iPhone / use o Safari" | qual parte é para ela |
| 5,2-9 | Safari, endereço digitado | onde começa |
| 9-12,7 | Toque em Compartilhar (zoom) | o primeiro botão |
| 12,7-16 | Folha → "Adicionar à Tela de Início" | o segundo |
| 16-18 | "Adicionar" no canto | o terceiro |
| 18-22 | O ícone cai na tela de início | que terminou |
| 22-23,5 | "No Android / use o Chrome" | a troca de aparelho |
| 23,5-34 | Chrome → ⋮ → Instalar app → Instalar | os mesmos passos no Android |
| 36-43 | O ícone cai, toque nele, o app abre em tela cheia + "Entre com seu e-mail e senha uma vez." | como fica e o login |
| 43-44,6 | Arco + "Studio Lis Cazais" | fechamento |

## O que é real e o que é ilustração
- **Real:** a tela de login (captura do CRM em 390x760 a 3x, sem dados de clientes), o ícone do PWA, o endereço, o nome "Studio Lis" e as fontes Italiana e Jost.
- **Ilustração:** a moldura do iPhone e do Android, as telas do sistema (folha de compartilhar, menu do Chrome, diálogo, tela de início) e os ícones genéricos dos outros apps. Foram redesenhados em HTML, sem usar marca nenhuma. O nome dos itens do menu muda um pouco entre versões do iOS e do Android, por isso a legenda do passo do Android cita a alternativa "Adicionar à tela inicial".

## Gates (números dos scripts)
- G0 PASS: duration 47.07 s matches --expect 47.07 s; audio stream present (look.py)
- G2 PASS: no run of > 3 flat frames
- G3 PASS: end hold 0.97 s; final shot 1.80 s = 4 % of the film
- G5 PASS (lint.mjs). Um WARN V4 aponta o texto cinza da tela "Adicionar" do iOS; é o cinza do próprio sistema e fica de propósito.
- Áudio: -17.2 LUFS integrated, true peak -1.3 dBFS (depois do loudnorm)
- G1 e G4, avaliados a olho na folha look-final/sheet.jpg: a câmera aproxima de cada alvo e tem um único destaque por quadro.
- MOTION: 1.3/255, abaixo da faixa humana. Foi escolha: é um tutorial, e cada passo fica parado o suficiente para a Lis ler e repetir.

## Quadros (uma frase cada)
1. O ícone do arco sobre o fundo ameixa, com a frase de abertura embaixo.
2. "No iPhone" em Italiana, centralizado.
3. O iPhone no Safari com o endereço sendo digitado.
4. Zoom no botão Compartilhar, com o toque dourado em cima.
5. A folha de compartilhar com "Adicionar à Tela de Início" destacado.
6. A tela "Tela de Início" com Adicionar em azul.
7. A tela de início do iOS com o ícone LC chegando.
8. O Android no Chrome com o menu ⋮ aberto.
9. O diálogo "Instalar app".
10. O ícone na tela do Android; o app abre em tela cheia.
11. O arco e "Studio Lis Cazais".

## O que ainda dá para melhorar
- Hoje a narração vem de uma única geração; se alguma frase soar estranha, dá para gerar só aquela de novo.
- Uma versão curta só com iPhone ou só com Android.
