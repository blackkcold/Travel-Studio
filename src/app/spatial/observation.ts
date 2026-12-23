export { type Layers, type Calibration, calibrated, layersOf } from '../../core3d';
export class FrameSample {
  private last?:number;
  private sample:number[]=[];
  reset(){this.sample=[];this.last=undefined;}
  end(){this.last=undefined;}
  render(time:number){
    if(this.last!==undefined&&time>this.last){
      this.sample.push(time-this.last);
      if(this.sample.length>300)this.sample.shift();
    }
    this.last=time;
  }
  summary(){
    const times=this.sample.slice().sort((a,b)=>a-b),n=times.length;
    if(n<5)return {samples:n};
    const p=(q:number)=>Number(times[Math.ceil(q*n)-1].toFixed(2));
    return {samples:n,p50Ms:p(.5),p95Ms:p(.95)};
  }
}
