import {
  AppstoreOutlined,
  BankOutlined,
  BookOutlined,
  CloudOutlined,
  CodeOutlined,
  CompassOutlined,
  CustomerServiceOutlined,
  DatabaseOutlined,
  FileProtectOutlined,
  FolderOutlined,
  HeartOutlined,
  HomeOutlined,
  InboxOutlined,
  KeyOutlined,
  LaptopOutlined,
  MailOutlined,
  PlayCircleOutlined,
  SafetyCertificateOutlined,
  ShoppingCartOutlined,
  StarOutlined,
  TeamOutlined,
  VideoCameraOutlined
} from '@ant-design/icons'

export const groupTone = (id) =>
  Array.from(String(id || '')).reduce((tone, character) => (tone + character.codePointAt(0)) % 5, 0)

export const fallbackIcons = [
  AppstoreOutlined,
  CompassOutlined,
  HomeOutlined,
  PlayCircleOutlined,
  LaptopOutlined,
  CustomerServiceOutlined,
  VideoCameraOutlined,
  HeartOutlined,
  SafetyCertificateOutlined,
  BankOutlined,
  CloudOutlined,
  DatabaseOutlined,
  BookOutlined,
  ShoppingCartOutlined,
  KeyOutlined
]

export const GROUP_ICON_OPTIONS = [
  { key: '', label: '自动推荐', Component: AppstoreOutlined },
  { key: 'FolderOutlined', label: '默认文件夹', Component: FolderOutlined },
  { key: 'FileProtectOutlined', label: '工作办公', Component: FileProtectOutlined },
  { key: 'CodeOutlined', label: '开发技术', Component: CodeOutlined },
  { key: 'CloudOutlined', label: '云服务器', Component: CloudOutlined },
  { key: 'DatabaseOutlined', label: '数据存储', Component: DatabaseOutlined },
  { key: 'BankOutlined', label: '银行金融', Component: BankOutlined },
  { key: 'ShoppingCartOutlined', label: '购物消费', Component: ShoppingCartOutlined },
  { key: 'HomeOutlined', label: '家庭生活', Component: HomeOutlined },
  { key: 'MailOutlined', label: '电子邮箱', Component: MailOutlined },
  { key: 'TeamOutlined', label: '社交沟通', Component: TeamOutlined },
  { key: 'KeyOutlined', label: '账号密钥', Component: KeyOutlined },
  { key: 'SafetyCertificateOutlined', label: '安全认证', Component: SafetyCertificateOutlined },
  { key: 'LaptopOutlined', label: '数码硬件', Component: LaptopOutlined },
  { key: 'BookOutlined', label: '学习知识', Component: BookOutlined },
  { key: 'CompassOutlined', label: '旅行出行', Component: CompassOutlined },
  { key: 'HeartOutlined', label: '健康医疗', Component: HeartOutlined },
  { key: 'PlayCircleOutlined', label: '游戏娱乐', Component: PlayCircleOutlined },
  { key: 'VideoCameraOutlined', label: '影音媒体', Component: VideoCameraOutlined },
  { key: 'CustomerServiceOutlined', label: '音乐广播', Component: CustomerServiceOutlined },
  { key: 'StarOutlined', label: '收藏重点', Component: StarOutlined },
  { key: 'InboxOutlined', label: '收集箱', Component: InboxOutlined }
]

export const GROUP_ICON_MAP = Object.fromEntries(
  GROUP_ICON_OPTIONS.filter((opt) => opt.key).map((opt) => [opt.key, opt.Component])
)

export const groupIcon = (name, index = 0) => {
  const value = String(name || '')
    .toLocaleLowerCase()
    .trim()
  if (/邮箱|邮件|mail/.test(value)) return MailOutlined
  if (/社交|聊天|social|群|好友|微信|qq|通讯/.test(value)) return TeamOutlined
  if (/开发|代码|工具|dev|git|api|技术|编程|脚本|测试/.test(value)) return CodeOutlined
  if (/云|cloud|主机|vps|服务器|server/.test(value)) return CloudOutlined
  if (/nas|存储|网盘|备份|硬盘|数据|drive|pan/.test(value)) return DatabaseOutlined
  if (/银行|金融|支付|理财|证券|基金|保险|钱包|资产|钱|币|card/.test(value)) return BankOutlined
  if (/购物|消费|商城|电商|买|交易|订单|shop|store/.test(value)) return ShoppingCartOutlined
  if (/工作|办公|职场|商业|项目|公司|业务|work|office|job/.test(value)) return FileProtectOutlined
  if (/学习|教育|阅读|学校|课程|知识|书籍|study|edu|book/.test(value)) return BookOutlined
  if (/娱乐|游戏|game|steam|开黑|epic|play/.test(value)) return PlayCircleOutlined
  if (/影视|视频|电影|tv|video|media|追剧|动漫|b站|bilibili|媒体/.test(value)) return VideoCameraOutlined
  if (/音乐|音频|music|播客|电台|song|网易云/.test(value)) return CustomerServiceOutlined
  if (/生活|日常|居|家|水电气|缴费|home|life/.test(value)) return HomeOutlined
  if (/出行|旅游|交通|酒店|车|机票|机|travel|trip|map/.test(value)) return CompassOutlined
  if (/数码|硬件|设备|电脑|手机|iot|pc|device/.test(value)) return LaptopOutlined
  if (/健康|医疗|医院|健身|运动|health/.test(value)) return HeartOutlined
  if (/安全|认证|证书|密匙|key|token|auth/.test(value)) return SafetyCertificateOutlined
  if (/其他|其它|常规|默认|全部|通用|分类|default|misc|other/.test(value)) return AppstoreOutlined

  // 若未匹配特定关键词，根据分组名称哈希 + index 动态轮换优质图标，避免满屏千篇一律的普通文件夹
  const hash =
    (Array.from(value).reduce((acc, char) => (acc * 37 + char.codePointAt(0)) % fallbackIcons.length, 0) + index) %
    fallbackIcons.length
  return fallbackIcons[hash]
}

export const getGroupComponent = (group, index = 0) => {
  if (group && group.icon && GROUP_ICON_MAP[group.icon]) {
    return GROUP_ICON_MAP[group.icon]
  }
  return groupIcon(group?.name, index)
}
