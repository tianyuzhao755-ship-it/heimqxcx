const places = [
 { id:'jinci', name:'晋祠博物馆', category:'人文古建', kicker:'古建与泉水', description:'沿着古树与泉水慢慢走，看看晋祠的古建筑与塑像。', tip:'适合留出半天，出发前查看预约与开放安排。' },
 { id:'tianlong', name:'天龙山石窟', category:'人文古建', kicker:'山间石窟', description:'走进山间，认识天龙山的石窟造像与历史。', tip:'可与晋祠方向一起规划，山路出行留意天气。' },
 { id:'museum', name:'山西博物院', category:'人文古建', kicker:'从文物认识山西', description:'从晋文化到山西历史，适合喜欢博物馆和文物故事的人。', tip:'建议提前查询预约、开放时间与临时展览。' },
 { id:'twin', name:'双塔寺', category:'人文古建', kicker:'太原地标', description:'走近城市标志性的双塔，感受老城的历史气息。', tip:'留意景区开放安排，适合搭配市区行程。' },
 { id:'zhonglou', name:'钟楼街', category:'街巷逛吃', kicker:'老城散步', description:'在街巷里边走边逛，感受太原老城与新生活交织的热闹。', tip:'可搭配柳巷、食品街，边走边寻找喜欢的风味。' },
 { id:'food', name:'太原食品街', category:'街巷逛吃', kicker:'一起尝点山西味', description:'逛小吃街，试试面食、山西风味与街头小吃。', tip:'按个人口味选择，营业情况以现场为准。' },
 { id:'oldtown', name:'太原古县城', category:'街巷逛吃', kicker:'城墙与街巷', description:'在城墙与街巷之间散步，看看这座城的另一面。', tip:'与晋祠方向搭配时，记得预留交通时间。' },
 { id:'mengshan', name:'蒙山大佛', category:'自然漫游', kicker:'山野与古迹', description:'去山里走走，沿途感受自然风景与石刻文化。', tip:'穿适合步行的鞋，提前查看天气及景区开放情况。' },
 { id:'botanic', name:'太原植物园', category:'自然漫游', kicker:'植物与建筑', description:'在植物园换个节奏，看看植物和温室建筑。', tip:'不同展区与季节体验不同，出发前查看公告。' },
 { id:'lake', name:'晋阳湖公园', category:'自然漫游', kicker:'湖边放空', description:'沿湖散步、吹风，给一天留一段轻松的空白。', tip:'注意天气变化，演出信息以主办方公布为准。' },
 { id:'fenhe', name:'汾河公园', category:'自然漫游', kicker:'城市里的水岸', description:'选一段河岸慢慢走，适合散步和轻松聊天。', tip:'园区较长，建议先选好具体入口。' }
];
places.push({id:'laojunying',name:'老军营小吃街',category:'街巷逛吃',tip:'店铺营业时间和摊位以当天为准，饭点人可能较多。'});
const scenes = [
 { id:'all', label:'随便看看', subtitle:'给出门一点灵感' },
 { id:'first', label:'初来太原', subtitle:'从这里认识这座城' },
 { id:'idle', label:'今天去哪', subtitle:'空下来就出去走走' },
 { id:'together', label:'想约个人', subtitle:'找个由头一起玩' },
 { id:'food', label:'边走边吃', subtitle:'尝尝太原的味道' },
 { id:'culture', label:'看点新鲜', subtitle:'古建和城市故事' }
];
const scenePlaces = {
 first:['jinci','museum','zhonglou','twin','oldtown'],
 idle:['laojunying','lake','fenhe','botanic','mengshan','food','zhonglou'],
 together:['laojunying','museum','zhonglou','botanic','fenhe','lake','food'],
 food:['laojunying','food','zhonglou','oldtown'], culture:['jinci','tianlong','museum','twin','oldtown']
};
// 内容为编辑策划的游玩灵感，不代表实地体验或商家合作。
const ideas = {
 laojunying:{title:'饭点别问吃啥，去老军营碰运气',mood:'嘴馋了 · 逛吃',hook:'来点具体的：先逛一圈，看看灌肠、碗托、面食里谁最先把你拿下。',play:'两个人各挑一样想吃的，边走边吃；不知道选什么，就先看哪家你们都想排队。',conversation:'今天这顿，谁选的更合你胃口？',invite:'饭点了！想去老军营边逛边吃，有没有人一起承担选择困难？'},
 food:{title:'灌肠不是肠，先吃再解释',mood:'第一次来 · 找点吃的',hook:'太原食品街逛一圈。看到灌肠、碗托这些名字，先别急着用字面意思理解。',play:'各选一样没吃过的山西风味；不确定口味就先问问店家是什么做的。',conversation:'今天最想推荐给朋友的是哪一口？',invite:'想去太原食品街试点没吃过的，有没有嘴替搭子？'},
 zhonglou:{title:'钟楼街见，见面以后再决定去哪',mood:'不知道去哪 · 随便逛',hook:'不用精密行程。钟楼街、柳巷一带走走，看见想进的店就拐进去。',play:'说好只决定见面地点，剩下的交给脚；饿了就找地方吃饭。',conversation:'今天哪一家店让你忍不住多看了一眼？',invite:'钟楼街集合，剩下的随缘。有人今天想出门吗？'},
 museum:{title:'博物院搭子：一人选一件，交换讲解',mood:'想长点见识 · 室内',hook:'山西博物院不需要一次看完。先各自找一件喜欢的展品，再回来分享。',play:'记住展品名字和你喜欢它的理由，讲不明白也没关系，现场看介绍。',conversation:'你选的是好看、好玩，还是故事最抓人？',invite:'征个山西博物院搭子：一人选一件展品，互相安利！'},
 lake:{title:'晋阳湖吹风局，允许全程不说话',mood:'有点累 · 湖边',hook:'今天不想营业，就去湖边坐坐。想聊天就聊，不想聊天也不尴尬。',play:'约好具体入口，带点喝的，找个能坐下来的地方待一会儿。',conversation:'想说话的话，聊聊最近最想偷懒的一天。',invite:'晋阳湖吹风局，允许发呆，有人一起吗？'},
 fenhe:{title:'汾河边走一段，走到哪儿算哪儿',mood:'下班以后 · 出去透气',hook:'不安排大项目。选一段河岸，走累了就停，饿了就去吃饭。',play:'先约具体入口和大概返程时间，省得两个人在河边互相找。',conversation:'今天不聊工作，聊点别的？',invite:'想去汾河边走一走，不卷步数，有人吗？'},
 botanic:{title:'天气不对？去植物园换个画风',mood:'想换心情 · 看植物',hook:'看一会儿植物，让脑子里的消息通知安静一下。',play:'出门前查查开放安排，挑想看的展区，走到哪儿算哪儿。',conversation:'今天你最想把哪盆植物搬回家？',invite:'想去太原植物园晃一圈，找个喜欢植物的搭子～'},
 jinci:{title:'第一次来太原，留半天给晋祠',mood:'初来太原 · 看古建',hook:'这里有古建筑、树和水，适合不着急地看看太原的老故事。',play:'提前查好开放与预约，挑你感兴趣的建筑和园林慢慢逛。',conversation:'你最喜欢哪一处细节？',invite:'想去晋祠慢慢逛半天，有喜欢古建的搭子吗？'},
 twin:{title:'去看双塔，顺便拍张「我来过」',mood:'太原地标 · 散步',hook:'第一次来认个地标，在太原久了也可以换个角度再看一次。',play:'到双塔寺附近找个喜欢的角度拍照，开放安排提前查一眼。',conversation:'同一个地方，你拍的和我拍的像一回事吗？',invite:'想去看看太原双塔，顺便拍照散步，有人一起吗？'},
 oldtown:{title:'去古县城逛街，不给自己排任务',mood:'周末空档 · 走走看看',hook:'街巷慢慢逛，看到想吃的、想看的再停下来。',play:'约好碰面入口，不必每条街都走，留点时间吃饭和闲逛。',conversation:'这条街里，你想在哪儿多待十分钟？',invite:'周末想去太原古县城随便逛逛，有人一起吗？'},
 mengshan:{title:'去蒙山走走，主打一个不赶路',mood:'想动一动 · 山野',hook:'给自己找个出门活动的理由，但不和任何人比赛。',play:'看好天气、交通和开放安排，穿双舒服的鞋，按体力走。',conversation:'中途休息的时候想吃点啥？',invite:'想去蒙山走走，慢慢爬，不竞速，来吗？'},
 tianlong:{title:'对石窟好奇？把天龙山留给周末',mood:'喜欢古建 · 山间行',hook:'给看造像和山景留出时间，不需要把行程塞满。',play:'出发前查开放及交通，按现场路线参观。',conversation:'你对哪处造像的故事最好奇？',invite:'想去天龙山看石窟，有没有愿意一起做功课的搭子？'}
};
const guidePlaces = places.map(p => ({...p, ...ideas[p.id]})).sort((a,b) => (a.id === 'laojunying' ? -1 : b.id === 'laojunying' ? 1 : 0));

module.exports = { scenes, scenePlaces, guidePlaces };
