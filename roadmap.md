# Roadmap — Módulo Inventário Patrimonial CCB Digital

- [x] ETAPA 1 — Analisar estrutura existente (igrejas, storage, envios, admin) e planejar tabelas e componentes
- [x] ETAPA 2 — Criar tabelas no banco de dados (migração aditiva + RLS + GRANTs) e hooks de persistência
- [x] ETAPA 3 — Criar Edge Function de extração de PDF/OCR (`parse-inventory-pdf`) e utilitários de agrupamento/classificação
- [x] ETAPA 4 — Criar navegação por abas (Documentos / Inventário) na tela inicial e tela inicial do Inventário
- [x] ETAPA 5 — Implementar importação de PDF, revisão/edição de dados extraídos e agrupamento automático
- [x] ETAPA 6 — Implementar conferência por quantidade, câmera (QR/código de barras) e busca manual, controle de etiquetas e bens extras
- [x] ETAPA 7 — Implementar gerador de relatórios PDF (7 tipos), integração de arquivamento na área Documentos e Dashboard Administrativa de Inventário
- [x] ETAPA 8 — Criar testes das regras de negócio, testar edge function e fluxos no navegador e verificar sistema original
- [x] SEGURANÇA — Restringir envios e dados de inventário com sessão administrativa e chaves por inventário
- [x] SEGURANÇA — Testar envio público, painel administrativo, conferência e permissões bloqueadas
- [x] SEGURANÇA — Atualizar os cinco achados selecionados após a verificação
- [x] CORREÇÃO — Publicar a versão compatível com a proteção e validar início, anexo do PDF e abertura da conferência no site
- [ ] LEITURA DE ETIQUETAS — Melhorar captura de códigos de barras, preservar o código completo (ex.: `22-4479 / 000001`) e permitir conferência antes de localizar o bem
- [x] CELULAR — Corrigir e validar no Android e iPhone o envio do PDF ao iniciar o inventário
- [x] SEGURANÇA DE ARQUIVOS — Preparar envio autorizado e validar importação em telas Android/iPhone, negativas de acesso e caminhos gerados pelo servidor
- [ ] SEGURANÇA DE ARQUIVOS — Ativar restrição somente das duas permissões selecionadas e atualizar seus achados; aguarda autorização para publicar junto, evitando interromper envios no site antigo
- [x] CONSELHO FISCAL — Sincronizar todos os formulários e tipos de qualquer mês, com assinaturas e testes da listagem completa