// Only exact media with complementary content review qualify. Every match is still scanned.
const reviewed = new Set([
  '52f3b6a20b3bb795613954dfcba3be8d2a03146d07351c2f99e9c357e6614cef', // demo.webm, 28 sampled frames
  // PNG contact sheets. Identical bytes share one review.
  '6c8bf763360484877363fb002a05d6eaaa6b797dadeb4225a05808b12bbfd55c', // asignaciones-cliente.png
  '36c9f52ad6171d4bf58403654dc764e4fe0d166dd0776e981f53d4b59207d884', // bandeja.png
  '1a8280b595fe1654e3fbbac547b5869efbe472ce5fe944b3c78c7e0591f42e75', // buscar-tarea.png
  '9580af74383f05b1d9dfbc253ec113d7c6220045fe46be6e9c2c15d2c970be64', // clientes.png
  'f22f2a7fb3139e14ff81c933afc0c31a74f3a4dc2fc3999bb38631a703f8494b', // confirmar-ocultar.png, ocultar-tarea.png
  'f15b8c54f790b258d70928be47541309e227b8496bd5dc111694895e94dc7749', // contacto-completo.png
  'fc5b15d32d4b9f5a4ad125cc61f85b68e440ce05f8a4cdc65615178ca5f614f2', // contacto-enviado.png
  'd92a88cd051c750104d6e3a9abbd9853a9e8de5f4c32b57cee392a859ad39a8e', // contacto.png
  'd38c6719b9eed7ee2056869c006c11ee6a6af7ed0ce092f9b9cca1b50220dd75', // correo-confirmado.png
  'f1e893fb2f5df9916b5ffac4ab84faa8ef23c036f6adc8d92789a73bbedd320f', // crear-cliente.png
  '5e06060411c014638a77dc80b82f9556cf8ec32db5cc4e517f37da8651cded2b', // crear-empresa.png
  '7d5473d24d7c0b6608d0b9bf2058ae6a8ca68e0c2b7aed6770b5b11abdc9ad4d', // crear-tarea.png
  '1c591656904347f4eb0e4800aaafcebebca6ced6414dbd80855c9c9c26add7ff', // crear-usuario.png
  '8543053cee6455993e2e989fe71e99875b908e4ec560f2cf44875d5d570b335c', // cuenta-sin-confirmar.png
  '45b84e0a2ff76d7a3e6cdee440481e1eb92c13f0cd0ff94567a74bf33189f26f', // detalle-cliente.png
  '60d6f0056d96b8b06b8c0ea0ff0d362c3f967312dc555189b550c785b964e49b', // detalle-contacto.png
  'fec531a5b833d17b5feffcd0f1af151b0fbd138393241df66cdd0b73c4eed124', // detalle-empresa.png
  '76c789b713a30983e383bc9175a1d27a686c85e54b1cf6be894454b611ecebec', // detalle-tarea.png
  '5121201c23a6d8ba07489ecc2b6df6cb05f406783ff1528c3953e815393bdca8', // detalle-usuario.png
  '83671a3e09bfaec06c7947c0b5b112e410aca96cd05962c291447be3f470da96', // editar-cliente.png
  '40efb644af41592c3285334dc3f26caad418b249ab71b86ca1e64f8637bfc8a8', // editar-empresa.png
  '8b0691316fa0190934599a7be673fecd7aa1c2808cc00783a365d2ad68fddea7', // editar-tarea.png
  'f12c6862f4f6787a40ea93636102f3c927845637825e203a98fc2df1b118f796', // editar-usuario.png
  'a71ca29754942b587cd9a9df8fe5c47ce06cca7345fae4f581d04757fc32ec63', // eliminar-cliente.png
  'a5462706a0e8ff0d884920de75f23a78247979f2f269f6bd615237fc96383c00', // eliminar-empresa.png
  '999b6f784943325b71563d7f86799cf780487809f63de0051d2ba5d88b996604', // eliminar-tarea.png
  '9f49d7794bc6199d3461bf101bf7a605acd8045c4bae4d3f66d59a62d5ef324e', // eliminar-usuario.png
  '3d2c094d4536d1e3009fdc1cac27f77a4f6b205be62f02b00449044ba877f06e', // empresas.png
  '8767f29219ebc2f78f661333778db8ce89e70c2c56d6a2dd5774bf95252cef68', // estado-cliente.png
  '16d2dee0ef6f20f2a15db62cf9b65554a73bc0c817e2343197789cd24cd0dda8', // formulario-cliente.png
  'b089afbad07b596c0f4f6f74ac10c4e51d8e0be3d8c2e959b78ac314259e54de', // formulario-empresa.png
  '9bd94acf295bd1651a8b820129624a784714216598a61acc90e5d3b2fa8a5479', // formulario-tarea.png
  '315f68806b6ef2e5175833e8f649f55d4600e1f2e21d2ce2d5b5af6d7be290af', // inicio.png
  '5cfc12e4d7ee8e879100920514492c20cda6939f2c546b4e96751973d512d2d9', // modo-oscuro.png
  '35bca49adcf11e37a0e9d5ca1daaa347c92e9b9f20bbd51910df52e17f7d6312', // ocultar-cliente.png
  '54245a76c02673563ff8d779c813a84157f3521f536ca5fa676671d00baf0175', // ocultar-empresa.png
  '382048117d9067a5cd2c25299fa3aae4e5966d67f84d8d852bfa5624a542edf8', // ocultar-usuario.png
  'eea37b3336bf54f6fcdf7c986610d915a43dadafc86b59ced99cee79889a0bb8', // reenviar-confirmacion.png
  '5a7b757a2093af0c659e35e47bbf0e2cf8ca041db8bf0fb889a28d13d62ed892', // registro-exitoso.png
  '711eb78b8cc68fd134d3b4288e4cfe3c48625b5dc4c85faf4cd3b1c037a5ffac', // registro.png
  'e802671ed7d08d3708735ddcac50c042e83d3b98039e854669e402f73a9346ea', // tarea-actualizada.png, tarea-completada.png
  'bd0fac07ca1e528f9754ab872d4413b2df358ad668c55b24cda6733a964c1674', // tarea-oculta.png
  'ac7b66a790396ee02b8cf80768fe1dfb44ac36a461cd50d49da54e6b3411f797', // tareas.png
  'e3a9c2fcecda07c24d4dcc245ff1dd57b64b344cc84a5803544388fc726cb55c', // usuarios.png
  'a37abf27d499ae0f05b30f6e20ce169e4b69b44726c1ce9ab48fb70b7482a18f', // dashboard-img.png
]);
export const reviewedMedia = sha256 => reviewed.has(sha256);
