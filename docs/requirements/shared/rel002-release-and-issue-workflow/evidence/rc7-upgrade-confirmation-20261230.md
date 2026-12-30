# REL002 · RC7 升级验收的启动确认

2026-12-30，候选 `d663068cd199474f3c4aae916844a98b20d9d484`，原发布 [52679788953](https://github.com/zhshenry/ai-bot/actions/runs/52679788953)。仅修订独立验收器。保留已发布的标签、四项资产和原始回执。

从 v0.2.4 经应用内更新器升级时，[第一次](https://github.com/zhshenry/ai-bot/actions/runs/52680903455/attempts/1)、[第二次](https://github.com/zhshenry/ai-bot/actions/runs/52680903455/attempts/2)及[第四次](https://github.com/zhshenry/ai-bot/actions/runs/52680903455/attempts/4)读到了原便利贴及其 ID，但安装器残留，作业超时。三次均不能作为成功回执。

[第三次](https://github.com/zhshenry/ai-bot/actions/runs/52680903455/attempts/3)记录的自动重启进程为 3120，版本 0.4.0-rc.7。验收器在后台服务就绪后主动终止进程。随后安装目录版本变为 0.2.4.0，进程 732 的父进程为旧版升级所启动的安装器 2252。现场符合主窗口确认前进程退出触发安装器回滚的条件。尚无证据表明正常等待启动也会回滚。

验收器先等同一临时安装目录的回滚备份清理完成，核对自动重启的进程、版本和应用包摘要，再进行原有的退出、重新打开及数据恢复检查。隔离测试覆盖备份仍在、进程丢失、被替换或版本回退。真实 Windows 结果以独立验收工作流及发行记录为准。
