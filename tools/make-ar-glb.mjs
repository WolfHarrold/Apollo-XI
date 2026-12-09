import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dequantize, center, textureCompress, prune, dedup } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
await doc.transform(dequantize(), center({ pivot: 'below' }), textureCompress({ encoder: sharp, targetFormat: 'png', resize: [2048, 2048] }), dedup(), prune());
// The NASA model is ~70% of true size (5.0 m tall vs the real 7.04 m); AR shows it life-size.
{ const sc = doc.getRoot().listScenes()[0]; const wrap = doc.createNode('LunarModule').setScale([1.405, 1.405, 1.405]);
  for (const n of sc.listChildren()) { sc.removeChild(n); wrap.addChild(n); } sc.addChild(wrap); }
for (const e of doc.getRoot().listExtensionsUsed()) if ([EXTMeshoptCompression.EXTENSION_NAME, EXTTextureWebP.EXTENSION_NAME, KHRMeshQuantization.EXTENSION_NAME].includes(e.extensionName)) e.dispose();
doc.getRoot().getAsset().copyright = 'Apollo Lunar Module: NASA 3D Resources';
await io.write(process.argv[3], doc);
console.log('ext', doc.getRoot().listExtensionsUsed().map((e) => e.extensionName));
