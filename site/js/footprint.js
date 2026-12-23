'use strict';

/* ---------- 我们的足迹地图（第三浏览视图 + 编辑器双通道城市选点器） ---------- */
(function initStoryFootprint() {
  var SVG_NS = 'http://www.w3.org/2000/svg';

  // 全国地级市/州/盟、直辖市与港澳台归一化坐标 [x, y]，由真实经纬度经 LCC 投影拟合校准至 site/img/gate/china-map.svg (1000×850, inset 2% / 96%)
  // 每项格式: [省份前缀, 城市简称, x, y, 可选景区/常用别名数组]
  var CITY_TABLE = [
    ['江西', '南昌', 0.7527, 0.6855],
    ['江西', '景德镇', 0.7752, 0.6674],
    ['江西', '萍乡', 0.7184, 0.7167, ["武功山"]],
    ['江西', '九江', 0.7527, 0.66, ["庐山"]],
    ['江西', '新余', 0.7376, 0.7093],
    ['江西', '鹰潭', 0.776, 0.6925, ["龙虎山"]],
    ['江西', '赣州', 0.7427, 0.7582],
    ['江西', '吉安', 0.7407, 0.7264, ["井冈山"]],
    ['江西', '宜春', 0.7284, 0.7106, ["明月山"]],
    ['江西', '抚州', 0.7638, 0.7022],
    ['江西', '上饶', 0.7914, 0.6851, ["婺源","三清山"]],
    ['云南', '昆明', 0.5147, 0.7995],
    ['云南', '曲靖', 0.5326, 0.7837],
    ['云南', '玉溪', 0.509, 0.8124, ["抚仙湖"]],
    ['云南', '保山', 0.4446, 0.7925],
    ['云南', '昭通', 0.5305, 0.7379],
    ['云南', '丽江', 0.4652, 0.7501],
    ['云南', '普洱', 0.4784, 0.8505],
    ['云南', '临沧', 0.4617, 0.8239],
    ['云南', '楚雄', 0.4895, 0.7952],
    ['云南', '红河', 0.5067, 0.8369, ["弥勒","建水"]],
    ['云南', '文山', 0.5415, 0.8355],
    ['云南', '西双版纳', 0.475, 0.8709, ["景洪","版纳"]],
    ['云南', '大理', 0.4649, 0.7815, ["洱海"]],
    ['云南', '德宏', 0.433, 0.8096],
    ['云南', '怒江', 0.439, 0.7753],
    ['云南', '迪庆', 0.4558, 0.726, ["香格里拉"]],
    ['福建', '福州', 0.8237, 0.739, ["平潭"]],
    ['福建', '厦门', 0.8059, 0.7822, ["鼓浪屿"]],
    ['福建', '莆田', 0.8203, 0.7552],
    ['福建', '三明', 0.7922, 0.7398],
    ['福建', '泉州', 0.8158, 0.7706],
    ['福建', '漳州', 0.7974, 0.7828, ["东山岛"]],
    ['福建', '南平', 0.8011, 0.7288, ["武夷山"]],
    ['福建', '龙岩', 0.7839, 0.7709],
    ['福建', '宁德', 0.8265, 0.7236, ["霞浦"]],
    ['', '北京', 0.7327, 0.4073],
    ['', '天津', 0.7479, 0.4256],
    ['', '上海', 0.8458, 0.6052],
    ['', '重庆', 0.5814, 0.6808],
    ['安徽', '合肥', 0.7689, 0.6047],
    ['安徽', '芜湖', 0.7916, 0.6125],
    ['安徽', '蚌埠', 0.7686, 0.5773],
    ['安徽', '淮南', 0.7626, 0.5855],
    ['安徽', '马鞍山', 0.7919, 0.6045],
    ['安徽', '淮北', 0.7554, 0.5534],
    ['安徽', '铜陵', 0.7817, 0.6244],
    ['安徽', '安庆', 0.7695, 0.6369],
    ['安徽', '黄山', 0.7948, 0.6529, ["宏村"]],
    ['安徽', '滁州', 0.7871, 0.5907],
    ['安徽', '阜阳', 0.7411, 0.5823],
    ['安徽', '宿州', 0.7592, 0.5606],
    ['安徽', '六安', 0.7566, 0.6087],
    ['安徽', '亳州', 0.7381, 0.5589],
    ['安徽', '池州', 0.7768, 0.6322],
    ['安徽', '宣城', 0.7986, 0.6216],
    ['', '澳门', 0.7242, 0.852],
    ['甘肃', '兰州', 0.5295, 0.5216],
    ['甘肃', '嘉峪关', 0.4375, 0.4283],
    ['甘肃', '金昌', 0.5013, 0.4606],
    ['甘肃', '白银', 0.5345, 0.5094],
    ['甘肃', '天水', 0.5627, 0.5573],
    ['甘肃', '武威', 0.5088, 0.4753],
    ['甘肃', '张掖', 0.4726, 0.4504],
    ['甘肃', '平凉', 0.5781, 0.5326],
    ['甘肃', '酒泉', 0.4408, 0.4294, ["敦煌"]],
    ['甘肃', '庆阳', 0.5947, 0.5275],
    ['甘肃', '定西', 0.5432, 0.5331],
    ['甘肃', '陇南', 0.5495, 0.5871],
    ['甘肃', '临夏', 0.5195, 0.5331],
    ['甘肃', '甘南', 0.514, 0.5487],
    ['广东', '广州', 0.717, 0.8292],
    ['广东', '韶关', 0.7197, 0.7867],
    ['广东', '深圳', 0.7336, 0.8418],
    ['广东', '珠海', 0.7248, 0.8497],
    ['广东', '汕头', 0.7823, 0.8144, ["潮汕","南澳岛"]],
    ['广东', '佛山', 0.7144, 0.8322],
    ['广东', '江门', 0.7146, 0.8433],
    ['广东', '湛江', 0.6637, 0.8815],
    ['广东', '茂名', 0.6742, 0.8706],
    ['广东', '肇庆', 0.7017, 0.833],
    ['广东', '惠州', 0.7393, 0.8268],
    ['广东', '梅州', 0.7691, 0.793],
    ['广东', '汕尾', 0.7586, 0.8323],
    ['广东', '河源', 0.7432, 0.8104],
    ['广东', '阳江', 0.6945, 0.8636],
    ['广东', '清远', 0.7118, 0.8159],
    ['广东', '东莞', 0.7266, 0.8307],
    ['广东', '中山', 0.7208, 0.8441],
    ['广东', '潮州', 0.7803, 0.8071],
    ['广东', '揭阳', 0.7758, 0.8105],
    ['广东', '云浮', 0.6938, 0.8372],
    ['广西', '南宁', 0.6225, 0.846],
    ['广西', '柳州', 0.641, 0.807],
    ['广西', '桂林', 0.6544, 0.7831, ["阳朔"]],
    ['广西', '梧州', 0.678, 0.8248],
    ['广西', '北海', 0.639, 0.8783, ["涠洲岛"]],
    ['广西', '防城港', 0.6236, 0.8742],
    ['广西', '钦州', 0.6292, 0.8665],
    ['广西', '贵港', 0.6461, 0.8369],
    ['广西', '玉林', 0.6581, 0.8473],
    ['广西', '百色', 0.5875, 0.8211],
    ['广西', '贺州', 0.6819, 0.8012],
    ['广西', '河池', 0.6149, 0.7998],
    ['广西', '来宾', 0.6379, 0.8216],
    ['广西', '崇左', 0.6035, 0.8583],
    ['贵州', '贵阳', 0.5854, 0.7529],
    ['贵州', '六盘水', 0.5516, 0.7557],
    ['贵州', '遵义', 0.5899, 0.7259],
    ['贵州', '安顺', 0.5729, 0.7633],
    ['贵州', '毕节', 0.5599, 0.7383],
    ['贵州', '铜仁', 0.6319, 0.7229],
    ['贵州', '黔西南', 0.5739, 0.7445],
    ['贵州', '黔东南', 0.6108, 0.753, ["西江千户苗寨","荔波"]],
    ['贵州', '黔南', 0.6025, 0.7617],
    ['海南', '海口', 0.6648, 0.9124],
    ['海南', '三亚', 0.6513, 0.9587, ["万宁"]],
    ['海南', '儋州', 0.6424, 0.9244],
    ['河北', '石家庄', 0.7055, 0.4582],
    ['河北', '唐山', 0.7622, 0.4094],
    ['河北', '秦皇岛', 0.7842, 0.3977, ["阿那亚","北戴河"]],
    ['河北', '邯郸', 0.7101, 0.4932],
    ['河北', '邢台', 0.7172, 0.4811],
    ['河北', '保定', 0.72, 0.4353],
    ['河北', '张家口', 0.7059, 0.3894],
    ['河北', '承德', 0.7547, 0.3771],
    ['河北', '沧州', 0.7441, 0.446],
    ['河北', '廊坊', 0.7382, 0.4158],
    ['河北', '衡水', 0.7263, 0.463],
    ['河南', '郑州', 0.6988, 0.5417],
    ['河南', '开封', 0.7104, 0.5389],
    ['河南', '洛阳', 0.6789, 0.5473],
    ['河南', '平顶山', 0.6934, 0.5668],
    ['河南', '安阳', 0.7089, 0.5066],
    ['河南', '鹤壁', 0.7081, 0.5155],
    ['河南', '新乡', 0.7028, 0.5273],
    ['河南', '焦作', 0.6912, 0.5309],
    ['河南', '濮阳', 0.7205, 0.5134],
    ['河南', '许昌', 0.7043, 0.5588],
    ['河南', '漯河', 0.7081, 0.5696],
    ['河南', '三门峡', 0.657, 0.5458],
    ['河南', '南阳', 0.6834, 0.5873],
    ['河南', '商丘', 0.7345, 0.5451],
    ['河南', '信阳', 0.7126, 0.6048],
    ['河南', '周口', 0.7199, 0.5669],
    ['河南', '驻马店', 0.7095, 0.5836],
    ['黑龙江', '哈尔滨', 0.8683, 0.227],
    ['黑龙江', '齐齐哈尔', 0.8227, 0.1973],
    ['黑龙江', '鸡西', 0.9366, 0.2208],
    ['黑龙江', '鹤岗', 0.9156, 0.1725],
    ['黑龙江', '双鸭山', 0.9319, 0.1862],
    ['黑龙江', '大庆', 0.8435, 0.2126],
    ['黑龙江', '伊春', 0.8925, 0.1692],
    ['黑龙江', '佳木斯', 0.9189, 0.1862],
    ['黑龙江', '七台河', 0.9345, 0.2088],
    ['黑龙江', '牡丹江', 0.9207, 0.2454],
    ['黑龙江', '黑河', 0.8611, 0.11],
    ['黑龙江', '绥化', 0.8706, 0.2039],
    ['黑龙江', '大兴安岭', 0.8129, 0.1178],
    ['湖北', '武汉', 0.72, 0.6425],
    ['湖北', '黄石', 0.7341, 0.6504],
    ['湖北', '十堰', 0.6536, 0.5994],
    ['湖北', '宜昌', 0.6656, 0.6464],
    ['湖北', '襄阳', 0.6781, 0.6124],
    ['湖北', '鄂州', 0.731, 0.6461],
    ['湖北', '荆门', 0.6813, 0.6362],
    ['湖北', '孝感', 0.7123, 0.6353],
    ['湖北', '荆州', 0.6834, 0.6534],
    ['湖北', '黄冈', 0.7305, 0.6446],
    ['湖北', '咸宁', 0.722, 0.661],
    ['湖北', '随州', 0.7011, 0.6176],
    ['湖北', '恩施', 0.6338, 0.6597, ["利川"]],
    ['湖南', '长沙', 0.7003, 0.7038],
    ['湖南', '株洲', 0.7047, 0.7133],
    ['湖南', '湘潭', 0.7012, 0.7137],
    ['湖南', '衡阳', 0.6961, 0.7376],
    ['湖南', '邵阳', 0.6749, 0.7313],
    ['湖南', '岳阳', 0.7014, 0.6756],
    ['湖南', '常德', 0.676, 0.6866],
    ['湖南', '张家界', 0.6536, 0.6867],
    ['湖南', '益阳', 0.6889, 0.6971],
    ['湖南', '郴州', 0.7067, 0.7643],
    ['湖南', '永州', 0.6791, 0.7512],
    ['湖南', '怀化', 0.6472, 0.7257],
    ['湖南', '娄底', 0.6839, 0.7189],
    ['湖南', '湘西', 0.6412, 0.7078, ["凤凰古城","凤凰"]],
    ['吉林', '长春', 0.8591, 0.2815],
    ['吉林', '吉林', 0.8776, 0.2762],
    ['吉林', '四平', 0.8469, 0.3013],
    ['吉林', '辽源', 0.8604, 0.3053],
    ['吉林', '通化', 0.8779, 0.3309],
    ['吉林', '白山', 0.8845, 0.3239],
    ['吉林', '松原', 0.8457, 0.2501],
    ['吉林', '白城', 0.8139, 0.245],
    ['吉林', '延边', 0.9268, 0.2867, ["延吉","长白山"]],
    ['江苏', '南京', 0.7958, 0.5941],
    ['江苏', '无锡', 0.8243, 0.6029],
    ['江苏', '徐州', 0.7631, 0.5459],
    ['江苏', '常州', 0.8173, 0.5963],
    ['江苏', '苏州', 0.8298, 0.6067],
    ['江苏', '南通', 0.8329, 0.589],
    ['江苏', '连云港', 0.7952, 0.5305],
    ['江苏', '淮安', 0.7948, 0.5554],
    ['江苏', '盐城', 0.8154, 0.558],
    ['江苏', '扬州', 0.8056, 0.5839],
    ['江苏', '镇江', 0.8064, 0.5889],
    ['江苏', '泰州', 0.8143, 0.5807],
    ['江苏', '宿迁', 0.7809, 0.549],
    ['辽宁', '沈阳', 0.8393, 0.3416],
    ['辽宁', '大连', 0.8204, 0.4165],
    ['辽宁', '鞍山', 0.8342, 0.3574],
    ['辽宁', '抚顺', 0.8462, 0.3348],
    ['辽宁', '本溪', 0.8436, 0.3455],
    ['辽宁', '丹东', 0.8603, 0.3798],
    ['辽宁', '锦州', 0.8046, 0.3641],
    ['辽宁', '营口', 0.8238, 0.371],
    ['辽宁', '阜新', 0.8098, 0.3392],
    ['辽宁', '辽阳', 0.8374, 0.3526],
    ['辽宁', '盘锦', 0.8195, 0.3603],
    ['辽宁', '铁岭', 0.8412, 0.3271],
    ['辽宁', '朝阳', 0.7922, 0.3543],
    ['辽宁', '葫芦岛', 0.8014, 0.3746],
    ['内蒙古', '呼和浩特', 0.6553, 0.3936],
    ['内蒙古', '包头', 0.6249, 0.4012],
    ['内蒙古', '乌海', 0.5766, 0.4298],
    ['内蒙古', '赤峰', 0.7653, 0.3419],
    ['内蒙古', '通辽', 0.8126, 0.2966],
    ['内蒙古', '鄂尔多斯', 0.6255, 0.4276],
    ['内蒙古', '呼伦贝尔', 0.7553, 0.1623],
    ['内蒙古', '巴彦淖尔', 0.5852, 0.402],
    ['内蒙古', '乌兰察布', 0.6773, 0.3873],
    ['内蒙古', '兴安', 0.8001, 0.2359],
    ['内蒙古', '锡林郭勒', 0.7161, 0.307],
    ['内蒙古', '阿拉善', 0.5598, 0.4508],
    ['宁夏', '银川', 0.5684, 0.4596],
    ['宁夏', '石嘴山', 0.5705, 0.447],
    ['宁夏', '吴忠', 0.5682, 0.4719],
    ['宁夏', '固原', 0.5705, 0.5212],
    ['宁夏', '中卫', 0.5518, 0.485],
    ['青海', '西宁', 0.4945, 0.5082],
    ['青海', '海东', 0.5, 0.511],
    ['青海', '海北', 0.4797, 0.4997, ["青海湖"]],
    ['青海', '黄南', 0.4985, 0.5355],
    ['青海', '海南', 0.4748, 0.5163],
    ['青海', '果洛', 0.4679, 0.5614],
    ['青海', '玉树', 0.4104, 0.596],
    ['青海', '海西', 0.4205, 0.4877],
    ['山东', '济南', 0.7534, 0.4862],
    ['山东', '青岛', 0.81, 0.4907],
    ['山东', '淄博', 0.7686, 0.4795],
    ['山东', '枣庄', 0.7621, 0.531],
    ['山东', '东营', 0.777, 0.4624],
    ['山东', '烟台', 0.8229, 0.4528],
    ['山东', '潍坊', 0.7875, 0.4789],
    ['山东', '济宁', 0.7478, 0.5181],
    ['山东', '泰安', 0.7541, 0.4974],
    ['山东', '威海', 0.8338, 0.4493],
    ['山东', '日照', 0.7978, 0.5094],
    ['山东', '临沂', 0.7789, 0.5207],
    ['山东', '德州', 0.7385, 0.4688],
    ['山东', '聊城', 0.7349, 0.4939],
    ['山东', '滨州', 0.7655, 0.4657],
    ['山东', '菏泽', 0.7295, 0.5254],
    ['山西', '太原', 0.6741, 0.4664],
    ['山西', '大同', 0.6819, 0.41],
    ['山西', '阳泉', 0.6913, 0.4648],
    ['山西', '长治', 0.687, 0.5069],
    ['山西', '晋城', 0.684, 0.5249],
    ['山西', '朔州', 0.6693, 0.4303],
    ['山西', '晋中', 0.6779, 0.4706],
    ['山西', '运城', 0.6533, 0.5398],
    ['山西', '忻州', 0.6761, 0.4525],
    ['山西', '临汾', 0.6602, 0.5126],
    ['山西', '吕梁', 0.6514, 0.4777],
    ['陕西', '西安', 0.6186, 0.5599],
    ['陕西', '铜川', 0.618, 0.5461],
    ['陕西', '宝鸡', 0.5891, 0.5613],
    ['陕西', '咸阳', 0.6147, 0.5605],
    ['陕西', '渭南', 0.6283, 0.5552],
    ['陕西', '延安', 0.625, 0.5035],
    ['陕西', '汉中', 0.5866, 0.5937],
    ['陕西', '榆林', 0.6267, 0.4608],
    ['陕西', '安康', 0.6224, 0.6008],
    ['陕西', '商洛', 0.6363, 0.5701],
    ['四川', '成都', 0.5358, 0.6557],
    ['四川', '自贡', 0.5492, 0.6877],
    ['四川', '攀枝花', 0.4932, 0.757],
    ['四川', '泸州', 0.5616, 0.6989],
    ['四川', '德阳', 0.5414, 0.6437],
    ['四川', '绵阳', 0.5463, 0.6351],
    ['四川', '广元', 0.5664, 0.6104],
    ['四川', '遂宁', 0.5632, 0.6576],
    ['四川', '内江', 0.5541, 0.6816],
    ['四川', '乐山', 0.5306, 0.683],
    ['四川', '南充', 0.5723, 0.6497],
    ['四川', '眉山', 0.5319, 0.67],
    ['四川', '宜宾', 0.547, 0.7024],
    ['四川', '广安', 0.5821, 0.6587],
    ['四川', '达州', 0.5964, 0.6392],
    ['四川', '雅安', 0.5173, 0.6719],
    ['四川', '巴中', 0.5828, 0.6237],
    ['四川', '资阳', 0.546, 0.6683],
    ['四川', '阿坝', 0.4931, 0.6005, ["九寨沟"]],
    ['四川', '甘孜', 0.4977, 0.6711, ["稻城","亚丁","理塘","康定"]],
    ['四川', '凉山', 0.5034, 0.7248, ["西昌"]],
    ['台湾', '台北', 0.8696, 0.7564, ["台湾"]],
    ['台湾', '高雄', 0.854, 0.8201],
    ['台湾', '台中', 0.8559, 0.7814],
    ['台湾', '台南', 0.8514, 0.8113],
    ['台湾', '花莲', 0.8741, 0.7817],
    ['西藏', '拉萨', 0.3003, 0.6709],
    ['西藏', '日喀则', 0.2591, 0.6752],
    ['西藏', '昌都', 0.4118, 0.6423],
    ['西藏', '林芝', 0.3593, 0.6762, ["鲁朗"]],
    ['西藏', '山南', 0.3115, 0.6822],
    ['西藏', '那曲', 0.3206, 0.6274],
    ['西藏', '阿里', 0.1132, 0.5683, ["冈仁波齐"]],
    ['', '香港', 0.7362, 0.8472],
    ['新疆', '乌鲁木齐', 0.2744, 0.311],
    ['新疆', '克拉玛依', 0.2379, 0.2598],
    ['新疆', '吐鲁番', 0.2967, 0.3365],
    ['新疆', '哈密', 0.3643, 0.347],
    ['新疆', '昌吉', 0.2702, 0.3056],
    ['新疆', '博尔塔拉', 0.1929, 0.2688],
    ['新疆', '巴音郭楞', 0.2456, 0.3594],
    ['新疆', '阿克苏', 0.1504, 0.3564],
    ['新疆', '克孜勒苏', 0.0791, 0.3763],
    ['新疆', '喀什', 0.0751, 0.3815],
    ['新疆', '和田', 0.1286, 0.455],
    ['新疆', '伊犁', 0.1778, 0.2914, ["赛里木湖"]],
    ['新疆', '塔城', 0.2134, 0.2248],
    ['新疆', '阿勒泰', 0.2931, 0.2092, ["喀纳斯"]],
    ['浙江', '杭州', 0.8267, 0.6337, ["西湖"]],
    ['浙江', '宁波', 0.8533, 0.638],
    ['浙江', '温州', 0.8432, 0.687],
    ['浙江', '嘉兴', 0.8348, 0.6196],
    ['浙江', '湖州', 0.8224, 0.6183],
    ['浙江', '绍兴', 0.8341, 0.6377],
    ['浙江', '金华', 0.8205, 0.6642],
    ['浙江', '衢州', 0.8065, 0.6695],
    ['浙江', '舟山', 0.8633, 0.6328, ["东极岛"]],
    ['浙江', '台州', 0.854, 0.6681],
    ['浙江', '丽水', 0.8275, 0.6782]
  ];

  var PRESET_CITIES = CITY_TABLE.map(function (row) {
    var prov = row[0];
    var name = row[1];
    var label = prov ? (prov + ' · ' + name) : name;
    var aliases = [name];
    if (prov) aliases.push(prov + name);
    if (row[4]) {
      for (var i = 0; i < row[4].length; i++) aliases.push(row[4][i]);
    }
    return { label: label, shortName: name, aliases: aliases, x: row[2], y: row[3] };
  });

  function normalizeToken(raw) {
    return String(raw || '')
      .trim()
      .replace(/[·・\-—/,\s]+/g, '')
      .replace(/(白族|彝族|哈尼族彝族|壮族苗族|傣族|傣族景颇族|藏族|傈僳族|藏族羌族|蒙古族藏族|回族|苗族侗族|布依族苗族|土家族苗族|朝鲜族|哈萨克|蒙古|柯尔克孜|黎族苗族|黎族)*自治州$/g, '')
      .replace(/(特别行政区|维吾尔自治区|回族自治区|壮族自治区|自治区|省)/g, '')
      .replace(/(市|地区|盟|县|区)$/g, '');
  }

  function extractShortCityName(placeName) {
    var raw = String(placeName || '').trim();
    if (!raw) return '足迹点';
    var parts = raw.split(/[·・/\s-]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : raw;
  }

  function matchCity(inputText) {
    var raw = String(inputText || '').trim();
    if (!raw) return null;
    var fullClean = normalizeToken(raw);
    var tailClean = normalizeToken(extractShortCityName(raw));
    if (!fullClean && !tailClean) return null;

    for (var i = 0; i < PRESET_CITIES.length; i++) {
      var city = PRESET_CITIES[i];
      if (normalizeToken(city.label) === fullClean || normalizeToken(city.shortName) === tailClean || normalizeToken(city.shortName) === fullClean) {
        return { label: city.label, shortName: city.shortName, x: city.x, y: city.y };
      }
      for (var a = 0; a < city.aliases.length; a++) {
        var al = normalizeToken(city.aliases[a]);
        if (al === fullClean || al === tailClean) {
          return { label: city.label, shortName: city.shortName, x: city.x, y: city.y };
        }
      }
    }
    return null;
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== '') el.textContent = text;
    return el;
  }

  function buildUnifiedMemoryCard(story, storyIndex, onOpenMemory) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'memory-card';
    button.dataset.storyIndex = String(storyIndex);
    button.setAttribute('aria-label', story.event.date + '，' + story.event.title + '，查看回忆');

    var photo = story.photos[0];
    var mediaWrap = makeEl('span', 'memory-card-media');
    var image = document.createElement('img');
    image.src = photo.thumb || photo.src;
    image.alt = '';
    image.width = 560;
    image.height = 350;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = function () {
      if (photo.src && image.src !== photo.src && photo.mediaType !== 'video') image.src = photo.src;
    };
    mediaWrap.appendChild(image);
    if (story.photos.some(function (p) { return p.mediaType === 'video'; })) {
      mediaWrap.appendChild(makeEl('span', 'memory-card-video-badge', '▶ 动态'));
    }
    button.appendChild(mediaWrap);

    var copy = makeEl('span', 'memory-card-copy');
    var dateText = story.event.placeName ? (story.event.date + ' · 📍 ' + extractShortCityName(story.event.placeName)) : story.event.date;
    copy.appendChild(makeEl('span', 'memory-card-date', dateText));
    copy.appendChild(makeEl('strong', '', story.event.title));

    var role = window.storySync && window.storySync.getRole();
    var excerpt = typeof window.buildStoryCardExcerpt === 'function'
      ? window.buildStoryCardExcerpt(story, role)
      : (story.event.text || '');
    copy.appendChild(makeEl('span', 'memory-card-excerpt', excerpt));

    var meta = makeEl('span', 'memory-card-meta');
    var videoCount = story.photos.filter(function (p) { return p.mediaType === 'video'; }).length;
    var photoOnlyCount = story.photos.length - videoCount;
    var countLabel = videoCount
      ? (photoOnlyCount ? photoOnlyCount + ' 张照片 · ' + videoCount + ' 段视频' : videoCount + ' 段短视频')
      : (story.photos.length + ' 张照片');
    meta.appendChild(makeEl('span', '', countLabel));
    meta.appendChild(makeEl('span', '', '打开回忆 ↗'));
    copy.appendChild(meta);
    button.appendChild(copy);
    button.addEventListener('click', function () {
      if (typeof onOpenMemory === 'function') onOpenMemory(storyIndex, button);
    });
    return button;
  }

  /* ---------- 主视图：我们的足迹地图渲染与缩放拖拽 ---------- */
  var mapState = {
    selectedKey: '',
    zoom: 1,
    panX: 0,
    panY: 0,
    bound: false
  };

  function applyMapTransform() {
    var canvasStage = document.getElementById('footprint-stage');
    var zoomReset = document.getElementById('footprint-zoom-reset');
    if (!canvasStage) return;
    if (mapState.zoom <= 1.01) {
      mapState.zoom = 1;
      mapState.panX = 0;
      mapState.panY = 0;
    }
    var maxPan = (mapState.zoom - 1) * 220;
    mapState.panX = Math.max(-maxPan, Math.min(maxPan, mapState.panX));
    mapState.panY = Math.max(-maxPan, Math.min(maxPan, mapState.panY));
    canvasStage.style.transform = 'translate3d(' + mapState.panX.toFixed(1) + 'px,' + mapState.panY.toFixed(1) + 'px,0) scale(' + mapState.zoom.toFixed(3) + ')';
    if (zoomReset) zoomReset.textContent = Math.round(mapState.zoom * 100) + '%';
  }

  function bindViewportInteractionsOnce() {
    if (mapState.bound) return;
    var viewport = document.getElementById('footprint-viewport');
    var zIn = document.getElementById('footprint-zoom-in');
    var zOut = document.getElementById('footprint-zoom-out');
    var zReset = document.getElementById('footprint-zoom-reset');
    if (!viewport) return;
    mapState.bound = true;

    function setZoom(next) {
      mapState.zoom = Math.max(1, Math.min(2.4, next));
      applyMapTransform();
    }

    if (zIn) zIn.addEventListener('click', function () { setZoom(mapState.zoom + 0.25); });
    if (zOut) zOut.addEventListener('click', function () { setZoom(mapState.zoom - 0.25); });
    if (zReset) zReset.addEventListener('click', function () { mapState.zoom = 1; mapState.panX = 0; mapState.panY = 0; applyMapTransform(); });

    var drag = null;
    viewport.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.footprint-pin, .footprint-zoom-controls') || mapState.zoom <= 1.01) return;
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: mapState.panX, oy: mapState.panY };
      try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
    });
    viewport.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      mapState.panX = drag.ox + (e.clientX - drag.sx);
      mapState.panY = drag.oy + (e.clientY - drag.sy);
      applyMapTransform();
    });
    function endDrag(e) {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      try { viewport.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(mapState.zoom + (e.deltaY < 0 ? 0.18 : -0.18));
    }, { passive: false });
  }

  function renderFootprintView(stories, options) {
    var opts = options || {};
    var panel = document.getElementById('footprint-panel');
    var routesSvg = document.getElementById('footprint-routes-svg');
    var pinsBox = document.getElementById('footprint-pins');
    var summaryEl = document.getElementById('footprint-summary');
    var unlocatedBtn = document.getElementById('footprint-unlocated-btn');
    var drawerTitle = document.getElementById('footprint-drawer-title');
    var drawerSub = document.getElementById('footprint-drawer-sub');
    var cityList = document.getElementById('footprint-city-list');
    if (!panel || !routesSvg || !pinsBox || !cityList) return;

    bindViewportInteractionsOnce();
    routesSvg.replaceChildren();
    pinsBox.replaceChildren();
    cityList.replaceChildren();

    var clusters = [];
    var clusterByKey = Object.create(null);
    var chronologicalStops = [];
    var unlocated = [];

    (stories || []).forEach(function (story, storyIndex) {
      var ev = story.event || {};
      var mx = typeof ev.mapX === 'number' ? ev.mapX : null;
      var my = typeof ev.mapY === 'number' ? ev.mapY : null;
      var place = String(ev.placeName || '').trim();

      if ((mx === null || my === null) && place) {
        var matched = matchCity(place);
        if (matched) {
          mx = matched.x;
          my = matched.y;
          if (!place) place = matched.label;
        }
      }

      if (mx === null || my === null) {
        unlocated.push({ story: story, storyIndex: storyIndex });
        return;
      }

      var shortName = extractShortCityName(place);
      var normKey = place ? normalizeToken(shortName) : '';
      var targetCluster = normKey ? clusterByKey[normKey] : null;

      if (!targetCluster) {
        for (var ci = 0; ci < clusters.length; ci++) {
          if (Math.hypot(clusters[ci].x - mx, clusters[ci].y - my) < 0.015) {
            targetCluster = clusters[ci];
            break;
          }
        }
      }

      if (!targetCluster) {
        var cKey = normKey || ('pt_' + clusters.length);
        targetCluster = {
          key: cKey,
          label: place || '足迹点',
          shortName: shortName,
          x: mx,
          y: my,
          items: []
        };
        clusters.push(targetCluster);
        if (normKey) clusterByKey[normKey] = targetCluster;
      }
      targetCluster.items.push({ story: story, storyIndex: storyIndex });
      chronologicalStops.push(targetCluster);
    });

    var locatedTotal = chronologicalStops.length;
    if (summaryEl) {
      summaryEl.textContent = clusters.length
        ? ('已点亮 ' + clusters.length + ' 座城市 · 串起 ' + locatedTotal + ' 段奔赴足迹')
        : '还没有标记过足迹城市，打开任意一段回忆点击“编辑回忆”即可点亮第一座城市';
    }

    if (unlocatedBtn) {
      unlocatedBtn.hidden = !unlocated.length;
      if (unlocated.length) {
        unlocatedBtn.textContent = '还有 ' + unlocated.length + ' 段回忆未标地点';
      }
    }

    // 默认选中：保持上次选中的有效城市，否则选中最新点亮的城市（无定位回忆时显示未标地点列表）
    var validSelection = mapState.selectedKey === '__unlocated__'
      ? Boolean(unlocated.length)
      : clusters.some(function (c) { return c.key === mapState.selectedKey; });

    if (!validSelection) {
      if (chronologicalStops.length) {
        mapState.selectedKey = chronologicalStops[chronologicalStops.length - 1].key;
      } else if (unlocated.length) {
        mapState.selectedKey = '__unlocated__';
      } else {
        mapState.selectedKey = '';
      }
    }

    // 绘制跨城市时间奔赴弧线（SVG viewBox 1000×850）
    var arcElements = [];
    var seenArcPairs = Object.create(null);
    for (var s = 0; s < chronologicalStops.length - 1; s++) {
      var fromC = chronologicalStops[s];
      var toC = chronologicalStops[s + 1];
      if (fromC.key === toC.key) continue;
      var pairKey = fromC.key < toC.key ? (fromC.key + '::' + toC.key) : (toC.key + '::' + fromC.key);
      if (seenArcPairs[pairKey]) continue;
      seenArcPairs[pairKey] = true;

      var x1 = fromC.x * 1000;
      var y1 = fromC.y * 850;
      var x2 = toC.x * 1000;
      var y2 = toC.y * 850;
      var dx = x2 - x1;
      var dy = y2 - y1;
      var dist = Math.hypot(dx, dy) || 1;
      var bulge = Math.min(78, Math.max(18, dist * 0.22));
      var nx = -dy / dist;
      var ny = dx / dist;
      // 控制弧线统一朝上方拱起，视觉更轻盈
      if (ny > 0) { nx = -nx; ny = -ny; }
      var cx = (x1 + x2) * 0.5 + nx * bulge;
      var cy = (y1 + y2) * 0.5 + ny * bulge;

      var pathEl = document.createElementNS(SVG_NS, 'path');
      pathEl.setAttribute('class', 'footprint-arc');
      pathEl.setAttribute('d', 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1));
      routesSvg.appendChild(pathEl);
      arcElements.push({ el: pathEl, a: fromC.key, b: toC.key });
    }

    var pinButtons = [];
    clusters.forEach(function (cluster) {
      var tier = cluster.items.length >= 5 ? 'tier-3' : (cluster.items.length >= 2 ? 'tier-2' : 'tier-1');
      var pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'footprint-pin ' + tier;
      pin.style.left = (cluster.x * 100).toFixed(3) + '%';
      pin.style.top = (cluster.y * 100).toFixed(3) + '%';
      pin.setAttribute('aria-label', cluster.label + '，共 ' + cluster.items.length + ' 段回忆');

      var dot = makeEl('span', 'footprint-pin-dot');
      var tag = makeEl('span', 'footprint-pin-tag');
      tag.appendChild(makeEl('span', '', cluster.shortName));
      tag.appendChild(makeEl('em', '', String(cluster.items.length)));
      pin.append(dot, tag);

      pin.addEventListener('click', function () {
        mapState.selectedKey = cluster.key;
        syncDrawerAndHighlights();
      });
      pinsBox.appendChild(pin);
      pinButtons.push({ key: cluster.key, el: pin, cluster: cluster });
    });

    if (unlocatedBtn) {
      unlocatedBtn.onclick = function () {
        mapState.selectedKey = '__unlocated__';
        syncDrawerAndHighlights();
      };
    }

    function syncDrawerAndHighlights() {
      pinButtons.forEach(function (item) {
        var active = item.key === mapState.selectedKey;
        item.el.classList.toggle('is-active', active);
        item.el.setAttribute('aria-pressed', String(active));
      });
      arcElements.forEach(function (arc) {
        var hit = arc.a === mapState.selectedKey || arc.b === mapState.selectedKey;
        arc.el.setAttribute('class', hit ? 'footprint-arc is-active' : 'footprint-arc');
      });
      if (unlocatedBtn) {
        unlocatedBtn.classList.toggle('is-active', mapState.selectedKey === '__unlocated__');
      }

      cityList.replaceChildren();

      if (mapState.selectedKey === '__unlocated__') {
        if (drawerTitle) drawerTitle.textContent = '待标记地点的回忆';
        if (drawerSub) drawerSub.textContent = '点开任意一段回忆 → 点底部“编辑回忆”即可补上城市坐标';
        unlocated.forEach(function (item) {
          cityList.appendChild(buildUnifiedMemoryCard(item.story, item.storyIndex, opts.onOpenMemory));
        });
        return;
      }

      var activeCluster = clusters.find(function (c) { return c.key === mapState.selectedKey; });
      if (!activeCluster) {
        if (drawerTitle) drawerTitle.textContent = '我们的足迹故事';
        if (drawerSub) drawerSub.textContent = '点亮地图上的城市后，这里会展开你们在当地留下的全部回忆。';
        cityList.appendChild(makeEl('p', 'timeline-empty', '暂时还没有带坐标的足迹回忆，去编辑一段回忆试试吧。'));
        return;
      }

      if (drawerTitle) drawerTitle.textContent = '📍 ' + activeCluster.label;
      if (drawerSub) drawerSub.textContent = '在这里留下了 ' + activeCluster.items.length + ' 段共同回忆';
      activeCluster.items.slice().reverse().forEach(function (item) {
        cityList.appendChild(buildUnifiedMemoryCard(item.story, item.storyIndex, opts.onOpenMemory));
      });
    }

    syncDrawerAndHighlights();
    applyMapTransform();
  }

  /* ---------- 编辑器：内置城市秒配 + 折叠迷你地图手点拾取器 ---------- */
  var pickerInstance = null;

  function createEditorLocationPicker() {
    if (pickerInstance) return pickerInstance;

    var placeInput = document.getElementById('gallery-editor-place');
    var datalist = document.getElementById('gallery-place-datalist');
    var statusEl = document.getElementById('gallery-place-status');
    var toggleBtn = document.getElementById('gallery-map-picker-toggle');
    var clearBtn = document.getElementById('gallery-place-clear');
    var miniBox = document.getElementById('gallery-mini-map-box');
    var miniStage = document.getElementById('gallery-mini-map-stage');
    var miniPin = document.getElementById('gallery-mini-map-pin');

    if (!placeInput) {
      return {
        setValue: function () {},
        getValue: function () { return { placeName: '', mapX: null, mapY: null }; }
      };
    }

    if (datalist && !datalist.childElementCount) {
      PRESET_CITIES.forEach(function (city) {
        var opt = document.createElement('option');
        opt.value = city.label;
        datalist.appendChild(opt);
      });
    }

    var state = {
      mapX: null,
      mapY: null,
      manualPinned: false
    };

    function refreshPickerUi(note) {
      var text = placeInput.value.trim();
      var hasCoords = typeof state.mapX === 'number' && typeof state.mapY === 'number';
      if (miniPin) {
        miniPin.hidden = !hasCoords;
        if (hasCoords) {
          miniPin.style.left = (state.mapX * 100).toFixed(2) + '%';
          miniPin.style.top = (state.mapY * 100).toFixed(2) + '%';
        }
      }
      if (clearBtn) {
        clearBtn.hidden = !text && !hasCoords;
      }
      if (statusEl) {
        if (note) {
          statusEl.textContent = note;
        } else if (hasCoords) {
          statusEl.textContent = state.manualPinned
            ? '✓ 已在地图手动落点'
            : ('✓ 已定位到地图（' + (text || '足迹点') + '）');
        } else if (text) {
          statusEl.textContent = '未命中预设城市，点右侧“地图选点”在地图上点一下即可定位';
        } else {
          statusEl.textContent = '选填：输入城市名自动定位，或展开小地图手点落位';
        }
      }
    }

    placeInput.addEventListener('input', function () {
      var val = placeInput.value.trim();
      if (!val) {
        state.mapX = null;
        state.mapY = null;
        state.manualPinned = false;
        refreshPickerUi();
        return;
      }
      var matched = matchCity(val);
      if (matched) {
        state.mapX = matched.x;
        state.mapY = matched.y;
        state.manualPinned = false;
        refreshPickerUi('✓ 已定位到地图（' + matched.label + '）');
      } else if (!state.manualPinned) {
        state.mapX = null;
        state.mapY = null;
        refreshPickerUi();
      } else {
        refreshPickerUi();
      }
    });

    if (toggleBtn && miniBox) {
      toggleBtn.addEventListener('click', function () {
        var nextOpen = miniBox.hidden;
        miniBox.hidden = !nextOpen;
        toggleBtn.setAttribute('aria-expanded', String(nextOpen));
        toggleBtn.textContent = nextOpen ? '收起地图 ▴' : '🗺️ 地图选点';
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        placeInput.value = '';
        state.mapX = null;
        state.mapY = null;
        state.manualPinned = false;
        refreshPickerUi();
      });
    }

    if (miniStage) {
      miniStage.addEventListener('click', function (e) {
        var rect = miniStage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
        var ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));
        state.mapX = Number(nx.toFixed(4));
        state.mapY = Number(ny.toFixed(4));
        state.manualPinned = true;
        if (!placeInput.value.trim()) {
          placeInput.value = '专属足迹点';
        }
        refreshPickerUi('✓ 已在地图手动落点');
      });
    }

    pickerInstance = {
      setValue: function (placeName, mapX, mapY) {
        placeInput.value = placeName || '';
        var hasSaved = typeof mapX === 'number' && typeof mapY === 'number';
        if (hasSaved) {
          state.mapX = mapX;
          state.mapY = mapY;
          var preset = matchCity(placeName || '');
          state.manualPinned = !preset || Math.hypot(preset.x - mapX, preset.y - mapY) > 0.01;
        } else if (placeName) {
          var hit = matchCity(placeName);
          state.mapX = hit ? hit.x : null;
          state.mapY = hit ? hit.y : null;
          state.manualPinned = false;
        } else {
          state.mapX = null;
          state.mapY = null;
          state.manualPinned = false;
        }
        if (miniBox && toggleBtn) {
          miniBox.hidden = true;
          toggleBtn.setAttribute('aria-expanded', 'false');
          toggleBtn.textContent = '🗺️ 地图选点';
        }
        refreshPickerUi();
      },
      getValue: function () {
        var text = placeInput.value.trim().slice(0, 40);
        var hasCoords = typeof state.mapX === 'number' && typeof state.mapY === 'number';
        if (!text && !hasCoords) {
          return { placeName: '', mapX: null, mapY: null };
        }
        if (text && !hasCoords) {
          var hit = matchCity(text);
          if (hit) {
            return { placeName: text, mapX: hit.x, mapY: hit.y };
          }
          return { placeName: text, mapX: null, mapY: null };
        }
        return {
          placeName: text || '专属足迹点',
          mapX: state.mapX,
          mapY: state.mapY
        };
      }
    };

    return pickerInstance;
  }

  function clearFootprintView() {
    var routesSvg = document.getElementById('footprint-routes-svg');
    var pinsBox = document.getElementById('footprint-pins');
    var cityList = document.getElementById('footprint-city-list');
    var unlocatedBtn = document.getElementById('footprint-unlocated-btn');
    if (routesSvg) routesSvg.replaceChildren();
    if (pinsBox) pinsBox.replaceChildren();
    if (cityList) cityList.replaceChildren();
    if (unlocatedBtn) unlocatedBtn.hidden = true;
    mapState.selectedKey = '';
    mapState.zoom = 1;
    mapState.panX = 0;
    mapState.panY = 0;
    applyMapTransform();
  }

  window.addEventListener('story-clear-sensitive-cache', clearFootprintView);

  window.storyFootprint = {
    cities: PRESET_CITIES,
    matchCity: matchCity,
    renderFootprintView: renderFootprintView,
    clearFootprintView: clearFootprintView,
    createEditorLocationPicker: createEditorLocationPicker
  };
})();
