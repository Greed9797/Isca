# Isca

## Atribuição da landing page CG

`index.html` captura a URL de entrada antes dos scripts de tracking e envia essa
atribuição em `response.referrerUrl` ao webhook n8n `landing-page`. O fallback
preserva o mesmo payload em `payload_original`.

Uma entrada com UTMs fica disponível na mesma aba por 30 minutos. Retornar à CG
sem query mantém a última entrada rastreada dentro desse período. Uma nova entrada
com UTMs substitui a anterior inteira, inclusive quando é parcial, para não
misturar campanha de anúncio com acesso pela bio.

Sem parâmetros na entrada nem atribuição válida na sessão, a página envia a URL
real sem inventar campanha. Os links dos anúncios precisam fornecer as UTMs.

Verificação de regressão: `npm test`.