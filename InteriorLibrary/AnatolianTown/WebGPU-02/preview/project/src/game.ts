import { defineGameModule } from "@forge/sdk";

export default defineGameModule({ id: "anatolia.preview", features: [], behaviors: [] });

if (typeof window !== "undefined") {
  const views: Record<string, unknown> = {
    Cephe: {"position":[58,7.95,52.3],"quaternion":[-0.07627336892464859,0,0,0.9970869436477868]},
    Sokak: {"position":[61.1,1.89,52.6],"quaternion":[0.09826697026980735,0.09098131290629626,-0.009022095633306684,0.9909513636128783]},
    Gunduz: {"position":[54,3.4,52.5],"quaternion":[0.056873641834668566,-0.11748782063538862,0.006739777460630425,0.9914214927398889]},
    Bakkal: {"position":[61.98,1.66,39.58],"quaternion":[-0.010712946765645735,0.03755258660436617,0.00040260599080079964,0.9992371459865442]},
    Geleneksel: {"position":[54.65,1.97,39.25],"quaternion":[-0.05120086185790121,0.041138625264918016,0.0021108958156913823,0.9978384786002071]},
    Salon: {"position":[54.81,5.39,39.19],"quaternion":[-0.09939491571177109,0.06823961234046876,0.006832672816622865,0.9926818828912178]},
    Mutfak: {"position":[61.42,5.42,39.21],"quaternion":[-0.10382516930302099,-0.03998313688292476,-0.004177226651315054,0.9937827900309524]},
    YatakOdasi: {"position":[53.65,8.44,39.21],"quaternion":[-0.13783892947255103,-0.08764533821177176,-0.012246349092374133,0.9864931581848467]},
    CepheYakin: {"position":[58,6.45,48.72],"quaternion":[-0.07137760169484139,0,0,0.9974493661215553]},
  };
  const pose = views[new URLSearchParams(location.search).get("view") || "Cephe"];
  if (pose) localStorage.setItem("forge.play.cameraPose", JSON.stringify(pose));
}
