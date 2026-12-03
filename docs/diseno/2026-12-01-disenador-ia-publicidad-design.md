# Diseñador IA para imágenes de publicidad

**Fecha:** 2026-12-01 · **Estado:** aprobado en conversación ("ya hagámoslo")

## Por qué
Los clientes, como el equipo comercial de Solmit con CONTIXA y KODA, hoy hacen sus anuncios en ChatGPT: foto realista, logo real, titular con una palabra resaltada, subtítulo, beneficios con íconos y llamada a la acción. Las imágenes de Publicidad, en cambio, salían como una foto simple, sin logo ni textos. La meta es que el CRM produzca ese tipo de anuncio. Para eso el usuario conversa con un "diseñador gráfico" de IA que arma el brief, pregunta lo que falta y solo después genera la imagen.

## Objetivos
- Un **Diseñador IA** (chat) en el paso Diseño. Propone un brief a partir de la idea y el producto: textos, diseño, escena y paleta. Hace como máximo 2 preguntas de lo que falta y respeta los textos que el usuario escriba.
- Un **brief visible y editable**: título, palabra a resaltar, subtítulo, frase junto al logo, de 0 a 6 beneficios, llamada a la acción, diseño, formato, escena y paleta.
- Hasta **3 imágenes de referencia**, cada una con un tipo: logo, producto, estilo o persona/lugar.
- **"Generar diseño"** se habilita solo con el brief mínimo: escena, y además título si el diseño no es libre. Antes de generar pasa por el aviso de costo, que muestra la calidad (por defecto Alta si hay textos) y la cantidad de referencias.
- El **prompt de dirección de arte** se arma de forma determinista desde el brief: textos exactos entre comillas, jerarquía tipográfica, composición según el diseño y uso de cada referencia según su tipo.
- **Modelo:** con referencias se usa `gpt-image-2.6-sunburst` en `/v1/images/edits`, que OpenAI recomienda cuando importa la precisión con imágenes de entrada. Sin referencias se usa `gpt-image-2.6-flare` en `/v1/images/generations`. Los formatos son 1:1 (1024×1024) y 4:5 (1024×1280).
- **Consumo:** el chat del diseñador se registra como `ad_designer` y la imagen como `ad_image`, con su costo real calculado por tokens. Requiere la migración 104, porque la regla CHECK actual rechazaba `ad_image`.

## Fuera de alcance (siguiente fase)
- Botón "Corregir" sobre la imagen generada.
- Revisión automática de ortografía.
- Guardar el logo y las capturas por producto.
- Niveles de calidad xhigh y max, que se agregarán cuando su precio esté confirmado.

## Enfoques considerados
1. **IA genera el anuncio completo a partir de un brief estructurado** (elegido). Es como se hicieron los ejemplos y da el look integrado. A veces sale una letra mal; eso se resuelve en la siguiente fase con "Corregir".
2. **IA genera solo la foto y textos y logo se superponen con plantillas propias.** Los textos salen perfectos, pero se ve "de plantilla" y cada diseño cuesta mucho construirlo.
3. **Solo un campo de texto libre con comillas.** Exige que el usuario sepa escribir prompts, que es justo lo que se quiere evitar.

## Decisiones del implementador
- El diseñador usa el modelo de texto configurado en la cuenta, con cualquier proveedor. No ve las imágenes: solo sabe su tipo.
- Las referencias se suben al bucket `ad-media` y el servidor las descarga. Solo se aceptan rutas que empiecen con el `account_id` de la cuenta.
- Si el brief no tiene ningún texto, se mantiene la regla actual de "sin textos en la imagen".
- El video sigue usando el flujo simple de antes.
