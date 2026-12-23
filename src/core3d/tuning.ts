type Coordinate = [number,number];
import type { Preset } from './scenes';

export const effects:Record<Preset,string>={
  theatre:'纸雕层次',globe:'风雪浓度',tide:'水位高度',fan:'金箔浓度',atlas:'等高线密度',
  filmstrip:'胶片弧度',cathedral:'玻璃颗粒',voxel:'地标高度',silk:'极光亮度',orbit:'星环倾角'
};
export type Tuning={focusX:number;focusY:number;intensity:number;crop:number;personal:boolean};
export const defaults:Tuning={focusX:0,focusY:0,intensity:.5,crop:0,personal:false};
export const backs={solid:'单图重建',sides:'侧面补全',stage:'微缩舞台',extend:'背景延伸',original:'原始空间'};
export type Back=keyof typeof backs;
export type SceneOptions=Tuning & import('./observation').Calibration & {back?:Back;preview?:boolean;route?:Coordinate[]};
export function frame({focusX,focusY,crop}:Tuning){
  const margin=Math.min(.65,Math.max(0,crop));
  return {left:(1+focusX)*margin*.5,top:(1+focusY)*margin*.5,size:1-margin};
}
